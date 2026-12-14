import { eurosTexte } from "../types/euros.js";
import type { Parametres } from "@kapital/content";
import { enregistrer, planComptableV1 } from "../comptabilite/index.js";
import type { EcritureComptable, GrandLivre } from "../comptabilite/types.js";
import {
  calculImpotSocietes,
  enregistrerImpotSocietes,
  parametresIsDepuis,
} from "../../../fonctionnalites/societe/regles/impots/calculs.js";
import { traiterPretsFinDeMois } from "../../../fonctionnalites/banque/regles/remboursement/finDeMois.js";
import { reglesRemboursementDepuis } from "../../../fonctionnalites/banque/regles/remboursement/parametres.js";
import {
  ebeDesEcritures,
  mesuresCovenantsFinDeMois,
} from "../../../fonctionnalites/banque/regles/suretes/covenants.js";
import { traiterGarantiesFinDeMois } from "../../../fonctionnalites/banque/regles/suretes/finDeMois.js";
import { reglesCovenantsDepuis, reglesSuretesDepuis } from "../../../fonctionnalites/banque/regles/suretes/regles.js";
import {
  coefficientsSalairesDepuisParametres,
  cotisationsPatronales,
  enregistrerPaieMensuelle,
  ecriturePaiementPaie,
} from "../../../fonctionnalites/salaries/regles/salaires/calculs.js";
import {
  ecritureAmortissementConstruction,
  ecritureEntretienLocal,
  suffixeLocal,
} from "../../../fonctionnalites/locaux/regles/achat.js";
import {
  bailTermineAu,
  ecritureRestitutionDepot,
  ecrituresMensuellesBail,
} from "../../../fonctionnalites/locaux/regles/bail.js";
import {
  ecritureAmortissementAmenagement,
  ecritureSortieAmenagement,
} from "../../../fonctionnalites/locaux/regles/entree.js";
import {
  amortissementMensuelModules,
  effetsPlan,
  modulesAchetes,
} from "../../../fonctionnalites/production/regles/atelier/effetsPlan.js";
import { constaterEtape, seuilsEtapesDepuis } from "../etapes/etapes.js";
import { ecrituresClotureBoutique } from "../../../fonctionnalites/stock-ventes/regles/boutique/boutique.js";
import type { Atelier, Entreprise } from "../types/entreprise.js";
import { centimes, type MoisJeu } from "../types/primitifs.js";
import type { Explication } from "../types/resultatMois.js";
import type {
  CumulMois,
  DonneesFinMois,
  ResultatClotureEntreprise,
  VentePerdueParProduit,
} from "./donneesMois.js";
import { agregatsDe, sommeAgregats } from "./agregats.js";
import { incrementerAnciennete, netMouvements512, sommeTvaCollectee } from "./flux.js";

function lireParametre(params: Parametres, cle: string): number {
  const v = params[cle]?.valeur;
  if (v === undefined || !Number.isFinite(v)) throw new Error(`Paramètre manquant : ${cle}`);
  return v;
}

/** Lignes de vente où la demande a dépassé le stock, directes d'abord. */
function ventesPerduesDepuisCumul(cumul: CumulMois): readonly VentePerdueParProduit[] {
  // AE-10 : la boutique est exclue : sa demande non servie vient aussi du plafond des
  // vendeurs, pas seulement du stock (voir pointMortBoutique pour la capacité).
  const lignes = Object.keys(cumul.demandeParLigne)
    .map((cle) => {
      const [produit, canal] = cle.split("|") as [string, string];
      return { cle, produit, canal, direct: canal === "vente_directe" };
    })
    .filter((l) => l.canal !== "boutique");
  // tri stable : ventes directes avant revendeurs, sinon ordre d'apparition
  const triees = [...lignes].sort((a, b) => Number(b.direct) - Number(a.direct));
  const perdues: VentePerdueParProduit[] = [];
  for (const l of triees) {
    const demandee = cumul.demandeParLigne[l.cle] ?? 0;
    const servie = cumul.serviParLigne[l.cle] ?? 0;
    if (servie < demandee) {
      perdues.push({
        produit: l.produit as VentePerdueParProduit["produit"],
        quantiteDemandee: demandee,
        quantiteServie: servie,
      });
    }
  }
  return perdues;
}

/**
 * Fin de mois : tout ce qui tombe à l'échéance du mois de jeu.
 * Paiement de la TVA du mois précédent, salaires et cotisations, loyer,
 * énergie, amortissement, échéance de prêt, déclaration de TVA, agios,
 * impôt de fin d'exercice, explications, ancienneté des salariés.
 *
 * `entreprise` est l'entreprise après les flux du mois ; `cumul` contient les
 * totaux des écritures du mois déjà passées. Le résultat ne liste que les
 * écritures passées par la clôture elle-même.
 */
/**
 * 3D-7 : avec plusieurs locaux, chacun doit avoir un identifiant distinct, sinon leurs
 * écritures (loyer, énergie, amortissements…) porteraient le même identifiant.
 */
function verifierIdentifiantsLocaux(ateliers: readonly Atelier[]): void {
  if (ateliers.length <= 1) return;
  const ids = new Set<string>();
  for (const a of ateliers) {
    if (a.id === undefined || a.id.length === 0) {
      throw new Error("Plusieurs locaux : chaque local doit avoir un identifiant (Atelier.id).");
    }
    if (ids.has(a.id)) throw new Error(`Deux locaux portent le même identifiant : ${a.id}.`);
    ids.add(a.id);
  }
}

export function cloturerMois(
  entreprise: Entreprise,
  cumul: CumulMois,
  donnees: DonneesFinMois,
  params: Parametres,
  mois: MoisJeu,
): ResultatClotureEntreprise {
  let ent = { ...entreprise };
  let gl: GrandLivre = planComptableV1();
  const ecrituresCloture: EcritureComptable[] = [];
  const loyerAteliersDuMois = ent.ateliers.reduce((s, a) => s + a.loyerMensuel, 0);
  const nbAteliersLoues = ent.ateliers.filter((a) => a.loyerMensuel > 0).length;

  function enr(ecriture: EcritureComptable): void {
    gl = enregistrer(gl, ecriture);
    ecrituresCloture.push(ecriture);
  }

  // Paiement TVA du mois précédent (44551 → 512)
  if (donnees.tvaAPayerCeMois > 0) {
    enr({
      id: `tva_paiement_${mois}_${ent.id}`,
      mois,
      libelle: `Paiement TVA mois précédent`,
      lignes: [
        { compte: "44551", sens: "debit", montant: donnees.tvaAPayerCeMois },
        { compte: "512", sens: "credit", montant: donnees.tvaAPayerCeMois },
      ],
    });
  }

  // Salaires
  const coeffsSalaires = coefficientsSalairesDepuisParametres(params);
  let totalSalairesBruts = 0;

  for (const salarie of ent.salaries) {
    if (salarie.id === undefined) continue;
    const cotisations = cotisationsPatronales({
      salaireBrutMensuel: salarie.salaireBrutMensuel,
      smicMensuelBrut: coeffsSalaires.smicMensuelBrut,
      tauxCotisationsSmic: coeffsSalaires.tauxCotisationsSmic,
      tauxCotisationsPleines: coeffsSalaires.tauxCotisationsPleines,
      seuilCotisationsPleinesEnSmic: coeffsSalaires.seuilCotisationsPleinesEnSmic,
    });
    // Enregistrement comptable 641+645 / 421+431
    gl = enregistrerPaieMensuelle(gl, {
      idEcriture: `salaire_${mois}_${salarie.id}`,
      mois,
      salaireBrutMensuel: salarie.salaireBrutMensuel,
      cotisationsPatronales: cotisations,
    });
    ecrituresCloture.push(gl.ecritures[gl.ecritures.length - 1]!);

    // Paiement immédiat : 421+431 débit, 512 crédit
    enr(
      ecriturePaiementPaie({
        idEcriture: `salaire_pmt_${mois}_${salarie.id}`,
        mois,
        libelle: `Paiement salaire ${salarie.id}`,
        salaireBrutMensuel: salarie.salaireBrutMensuel,
        cotisationsPatronales: cotisations,
      }),
    );

    totalSalairesBruts += salarie.salaireBrutMensuel;
  }

  // Ateliers : loyer, énergie, amortissement. 3D-7 : chaque local paie les siens ; ses écritures
  // portent son identifiant (suffixeLocal) dès qu'il en a un.
  verifierIdentifiantsLocaux(ent.ateliers);
  const kwhParPoste = lireParametre(params, "energie_kwh_par_poste_mois");
  const prixElecParKwh = lireParametre(params, "prix_electricite_pro");
  const postesFournis = lireParametre(params, "bail_machines_a_la_signature");
  const ateliersApres = ent.ateliers.map((atelier) => {
    const suffixe = suffixeLocal(atelier.id);

    // Loyer (613) et charges locatives (614) ; un atelier d'avant AE-5 n'a pas de charges.
    for (const ecriture of ecrituresMensuellesBail(
      ent.id,
      mois,
      atelier.loyerMensuel,
      atelier.bail?.chargesMensuelles ?? centimes(0),
      atelier.id,
    )) {
      enr(ecriture);
    }

    // Propriétaire (AE-6) : entretien du local (614) et amortissement de la construction (681 / 2813)
    if (atelier.achat) {
      const entretien = ecritureEntretienLocal(ent.id, mois, atelier.achat, atelier.id);
      if (entretien) enr(entretien);
      const amortConstruction = ecritureAmortissementConstruction(ent.id, mois, atelier.achat, atelier.id);
      if (amortConstruction) enr(amortConstruction);
    }

    // Aménagement payé à l'entrée (bail ou achat) : amortissement linéaire (681 / 28135).
    const amenagement = atelier.bail?.amenagement ?? atelier.achat?.amenagement ?? centimes(0);
    if (amenagement > 0) {
      const moisDepart = atelier.bail?.moisSignature ?? atelier.achat?.moisAchat ?? mois;
      const amortAmenagement = ecritureAmortissementAmenagement(
        ent.id,
        mois,
        amenagement,
        moisDepart,
        lireParametre(params, "local_amortissement_amenagement_mois"),
        atelier.id,
      );
      if (amortAmenagement) enr(amortAmenagement);
    }

    // 3D-3 : énergie par poste posé (paramètre energie_kwh_par_poste_mois × prix du kWh).
    const postesPoses = effetsPlan(atelier.modules).postesEquipes;
    const energieCentimes = centimes(Math.round(postesPoses * kwhParPoste * prixElecParKwh));
    if (energieCentimes > 0) {
      enr({
        id: `energie_${mois}_${ent.id}${suffixe}`,
        mois,
        libelle: `Énergie atelier (${postesPoses} poste${postesPoses > 1 ? "s" : ""})`,
        lignes: [
          { compte: "606", sens: "debit", montant: energieCentimes },
          { compte: "512", sens: "credit", montant: energieCentimes },
        ],
      });
    }

    // 3D-3 : amortissement linéaire du matériel réellement acheté (prix / amortissement_mois du
    // catalogue), plafonné au matériel restant au bilan. Les postes fournis avec le local
    // (bail_machines_a_la_signature) ne sont pas à l'actif, donc pas amortis.
    const amortMensuel = amortissementMensuelModules(atelier.modules, postesFournis, atelier.materiel);
    if (amortMensuel > 0) {
      enr({
        id: `amort_${mois}_${ent.id}${suffixe}`,
        mois,
        libelle: `Amortissement du matériel de l'atelier`,
        lignes: [
          { compte: "681", sens: "debit", montant: amortMensuel },
          { compte: "2815", sens: "credit", montant: amortMensuel },
        ],
      });
    }
    const valeurBrute =
      atelier.materiel?.valeurBrute ??
      centimes(modulesAchetes(atelier.modules, postesFournis).reduce((s, m) => s + m.prix, 0));
    return {
      ...atelier,
      materiel: {
        valeurBrute,
        amortissementsCumules: centimes((atelier.materiel?.amortissementsCumules ?? 0) + amortMensuel),
      },
    };
  });
  ent = { ...ent, ateliers: ateliersApres };

  // AE-10 : boutiques : loyer et charges dès la signature, amortissement des agencements dès l'ouverture.
  if (ent.pointsDeVente !== undefined && ent.pointsDeVente.length > 0) {
    const pointsDeVente = ent.pointsDeVente.map((pdv) => {
      const r = ecrituresClotureBoutique(pdv, mois);
      for (const ecriture of r.ecritures) enr(ecriture);
      return r.pointDeVente;
    });
    ent = { ...ent, pointsDeVente };
  }

  // Fin de bail : dernier mois payé, le dépôt et la caution reviennent, l'aménagement sort, le local est libéré.
  // 3D-7 : local par local ; les autres locaux de la société ne bougent pas.
  if (ent.ateliers.some((a) => a.bail && bailTermineAu(a.bail, mois))) {
    const restants = ent.ateliers.filter((a) => {
      if (!a.bail || !bailTermineAu(a.bail, mois)) return true;
      const sortie = ecritureSortieAmenagement(
        ent.id,
        mois,
        a.bail,
        lireParametre(params, "local_amortissement_amenagement_mois"),
        a.id,
      );
      if (sortie) enr(sortie);
      const restitution = ecritureRestitutionDepot(ent.id, mois, a.bail, a.id);
      if (restitution) enr(restitution);
      return false;
    });
    ent = { ...ent, ateliers: restants };
  }

  // Prêts : échéances, incidents de paiement et déchéance du terme (chantier B banque,
  // fonctionnalites/banque/decisions/B-remboursement.md). Une échéance est payée tant que la
  // trésorerie reste au-dessus du découvert autorisé ; sinon elle est impayée (pénalité,
  // intérêts capitalisés) et, au N-ième impayé en cours, tout le prêt devient exigible.
  // Garde-fou conservé : une échéance déjà payée n'est jamais repayée (echeanceDuMois).
  const bilanPrets = traiterPretsFinDeMois({
    prets: ent.prets,
    tresorerie: entreprise.tresorerie + netMouvements512(ecrituresCloture),
    mois,
    regles: reglesRemboursementDepuis(params),
  });

  for (const ecriture of bilanPrets.ecritures) enr(ecriture);
  ent = { ...ent, prets: bilanPrets.prets };

  // Fusion B + D : covenants vérifiés, puis sûretés appelées pour chaque prêt déchu ce mois-ci
  // (decisions/D-besoin-garanties.md, « Fusion »). Les mesures ajoutent le mois en cours (pas du
  // mois et écritures de la clôture déjà passées) à la base lue en base de données.
  const remboursementRegles = reglesRemboursementDepuis(params);
  const agregatsCloture = agregatsDe(ecrituresCloture, gl.comptes);
  const mesures = donnees.baseCovenants
    ? mesuresCovenantsFinDeMois(donnees.baseCovenants, {
        resultatMois:
          cumul.agregats.produits - cumul.agregats.charges + agregatsCloture.produits - agregatsCloture.charges,
        ebeMois: cumul.agregats.produits - cumul.agregats.charges + ebeDesEcritures(ecrituresCloture),
      })
    : null;
  const garanties = traiterGarantiesFinDeMois({
    entreprise: ent,
    grandLivre: gl,
    pretsDechus: bilanPrets.pretsDechus,
    mois,
    tresorerie: entreprise.tresorerie + netMouvements512(ecrituresCloture),
    mesures,
    regles: {
      remboursement: remboursementRegles,
      suretes: reglesSuretesDepuis(params),
      covenants: reglesCovenantsDepuis(params),
    },
  });
  gl = garanties.grandLivre;
  ecrituresCloture.push(...garanties.ecritures);
  ent = garanties.entreprise;

  // Déclaration TVA du mois (toute la TVA collectée pendant le mois)
  const tvaCollecteeCeMois = cumul.agregats.tvaCollectee + sommeTvaCollectee(ecrituresCloture);
  if (tvaCollecteeCeMois > 0) {
    const tvaCollecteeArrondie = centimes(Math.round(tvaCollecteeCeMois));
    enr({
      id: `tva_declaration_${mois}_${ent.id}`,
      mois,
      libelle: `Déclaration TVA mensuelle`,
      lignes: [
        { compte: "44571", sens: "debit", montant: tvaCollecteeArrondie },
        { compte: "44551", sens: "credit", montant: tvaCollecteeArrondie },
      ],
    });
  }

  // Découvert et agios. Point de départ : la trésorerie courante de l'entreprise, qui suit déjà la
  // banque (512) au fil des pas ET des écritures passées par une route en cours de mois (publicité
  // 623 / 512…, rechargée depuis la base à chaque lot). Repartir de cumul.tresorerieDebutMois + les
  // seuls pas oublierait ces dernières. On y ajoute les mouvements de la clôture elle-même.
  const tresorerieCourante = entreprise.tresorerie;
  const tresorerieFinAvantStatut = tresorerieCourante + netMouvements512(ecrituresCloture);

  let moisDecouvertConsecutifsApres = donnees.moisDecouvertConsecutifs;
  if (tresorerieFinAvantStatut < 0) {
    // Agios : taux annuel du paramètre, ramené au mois.
    const tauxAgios = lireParametre(params, "agios_taux_annuel");
    const agios = centimes(Math.round((Math.abs(tresorerieFinAvantStatut) * tauxAgios) / 12));
    if (agios > 0) {
      enr({
        id: `agios_${mois}_${ent.id}`,
        mois,
        libelle: `Agios découvert bancaire`,
        lignes: [
          { compte: "661", sens: "debit", montant: agios },
          { compte: "512", sens: "credit", montant: agios },
        ],
      });
    }
    moisDecouvertConsecutifsApres = donnees.moisDecouvertConsecutifs + 1;
  } else {
    moisDecouvertConsecutifsApres = 0;
  }

  let nouveauStatut = ent.statut;
  // Chantier B + D : une déchéance du terme qui laisse une dette après l'appel des sûretés met
  // aussitôt l'entreprise en difficulté (prêt en défaut) ; toute couverte, le prêt est soldé.
  if (
    moisDecouvertConsecutifsApres >= lireParametre(params, "decouvert_mois_avant_difficulte") ||
    garanties.pretsDechus.some((d) => (d.resteDuApresSuretes ?? d.resteDu) > 0)
  ) {
    nouveauStatut = "en_difficulte";
  }

  // IS de fin d'exercice (tous les 12 mois)
  // Mois comptés depuis 0 (comme worlds.mois_courant) : l'exercice se clôt au 12e mois (11, 23…).
  if ((mois + 1) % 12 === 0) {
    const totaux = sommeAgregats(cumul.agregats, agregatsDe(ecrituresCloture, gl.comptes));
    // L'exercice entier : les mois déjà clos (lus dans le grand livre) plus ce dernier mois.
    const resultatExercice = (donnees.resultatExerciceAvantMois ?? 0) + totaux.produits - totaux.charges;
    const resultatImposable = centimes(Math.max(0, resultatExercice));
    const is = calculImpotSocietes(resultatImposable, parametresIsDepuis(params));

    if (is > 0) {
      gl = enregistrerImpotSocietes(gl, {
        idEcriture: `is_${mois}_${ent.id}`,
        mois,
        montant: is,
      });
      ecrituresCloture.push(gl.ecritures[gl.ecritures.length - 1]!);
      // Paiement immédiat de l'IS
      enr({
        id: `is_pmt_${mois}_${ent.id}`,
        mois,
        libelle: `Paiement IS annuel`,
        lignes: [
          { compte: "444", sens: "debit", montant: is },
          { compte: "512", sens: "credit", montant: is },
        ],
      });
    }
  }

  // Explications
  const ventesPerdues = ventesPerduesDepuisCumul(cumul);
  const tresorerieFin = centimes(tresorerieCourante + netMouvements512(ecrituresCloture));
  const variationTresorerie = centimes(tresorerieFin - cumul.tresorerieDebutMois);
  const signVariation = variationTresorerie >= 0 ? "+" : "";

  const explications: Explication[] = [
    {
      cle: "tresorerie",
      message: `Trésorerie : ${eurosTexte(cumul.tresorerieDebutMois)} → ${eurosTexte(tresorerieFin)} (variation : ${signVariation}${eurosTexte(variationTresorerie)})`,
    },
  ];

  if (totalSalairesBruts > 0) {
    explications.push({
      cle: "salaires",
      message: `Salaires bruts : ${eurosTexte(totalSalairesBruts)}`,
    });
  }

  if (loyerAteliersDuMois > 0) {
    explications.push({
      cle: "loyer",
      message:
        nbAteliersLoues > 1
          ? `Loyers des ateliers (${nbAteliersLoues} locaux) : ${eurosTexte(centimes(loyerAteliersDuMois))}`
          : `Loyer atelier : ${eurosTexte(centimes(loyerAteliersDuMois))}`,
    });
  }

  // Chantier B : échéance impayée, déchéance du terme ; chantier D : covenants, sûretés appelées.
  explications.push(...bilanPrets.explications, ...garanties.explications);

  if (cumul.chiffreAffairesHt > 0) {
    explications.push({
      cle: "ventes",
      message: `Chiffre d'affaires HT : ${eurosTexte(cumul.chiffreAffairesHt)}, ventes directes : ${cumul.piecesDirectes} pièces`,
    });
  }

  if (ventesPerdues.length > 0) {
    const totalPerdues = ventesPerdues.reduce(
      (sum, v) => sum + (v.quantiteDemandee - v.quantiteServie),
      0,
    );
    explications.push({
      cle: "ventes_perdues",
      message: `Stock insuffisant : ${totalPerdues} pièces non livrées`,
    });
  }

  // Mise à jour de l'état de l'entreprise
  ent = incrementerAnciennete(ent);
  ent = { ...ent, tresorerie: tresorerieFin, statut: nouveauStatut };

  // Constat d'étape : les compteurs cumulés depuis la création sont déjà à jour (ils
  // augmentent à chaque vente, voir cumulsEtape.ts) ; la clôture ne les rajoute pas.
  const cumulsEtape = {
    piecesVendues: ent.cumulsEtape?.piecesVendues ?? 0,
    chiffreAffairesHt: centimes(ent.cumulsEtape?.chiffreAffairesHt ?? 0),
  };
  const etapeApres = constaterEtape(
    { etape: ent.etape, cumuls: cumulsEtape, tresorerie: tresorerieFin, notoriete: ent.marque.notoriete },
    seuilsEtapesDepuis(params),
  );
  ent = { ...ent, etape: etapeApres, cumulsEtape };

  return {
    entrepriseApres: ent,
    ecritures: ecrituresCloture,
    ventesPerdues,
    explications,
    moisDecouvertConsecutifsApres,
    etapeApres,
    // Chantier B : ce que la clôture a fait des prêts (pretsDechus : appel des sûretés, chantier D).
    prets: {
      echeancesPayees: bilanPrets.echeancesPayees,
      incidents: bilanPrets.incidents,
      pretsDechus: garanties.pretsDechus,
      echeanciersModifies: bilanPrets.echeanciersModifies,
      evenements: [...bilanPrets.evenements, ...garanties.evenements],
      garanties: {
        constatsCovenants: garanties.constatsCovenants,
        appelsSuretes: garanties.appelsSuretes,
        changementsLocaux: garanties.changementsLocaux,
        changementsPointsDeVente: garanties.changementsPointsDeVente,
      },
    },
  };
}

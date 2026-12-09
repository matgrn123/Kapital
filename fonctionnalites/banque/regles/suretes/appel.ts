import { ajouterCompte, enregistrer } from "../../../../noyau/regles/comptabilite/index.js";
import type { Compte, EcritureComptable, GrandLivre, LigneEcriture } from "../../../../noyau/regles/comptabilite/types.js";
import type {
  Atelier,
  Entreprise,
  LigneStockFini,
  LigneStockMatiere,
  PointDeVente,
  Pret,
} from "../../../../noyau/regles/types/entreprise.js";
import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import { centimes, type Centimes, type MoisJeu } from "../../../../noyau/regles/types/primitifs.js";
import type { SureteExigee, TypeSurete } from "../types.js";
import type { ReglesSuretes } from "./regles.js";
import { DESCRIPTION_SURETES } from "./textes.js";

// Chantier D : appel des sûretés d'un prêt dont le terme est déchu (fonction pure).
// Le capital restant dû devient exigible ; le prêteur réalise ses sûretés dans cet ordre :
//   1. sûretés réelles : hypothèque (local), gage du matériel, nantissement du fonds, gage des stocks ;
//   2. caution du dirigeant (personnelle, bornée à son montant) ;
//   3. garantie publique, sur la perte finale : elle indemnise la banque, ta dette reste due.
// Chaque réalisation passe une écriture équilibrée. Voir decisions/D-besoin-garanties.md.

/**
 * Comptes utilisés par l'appel des sûretés et absents du plan V1. Ils sont ajoutés au grand livre
 * ici ; à la fusion, les ajouter aussi à PLAN_COMPTABLE_V1 et à apps/web/lib/comptes.ts.
 */
export const COMPTES_APPEL_SURETES: readonly Compte[] = [
  { numero: "455", libelle: "Associés - comptes courants", type: "passif" },
  { numero: "671", libelle: "Charges exceptionnelles sur opérations de gestion", type: "charges" },
  { numero: "675", libelle: "Valeurs comptables des éléments d'actif cédés", type: "charges" },
  { numero: "775", libelle: "Produits des cessions d'éléments d'actif", type: "produits" },
];

/** Ordre de réalisation : réelles d'abord, personnelles ensuite, garant public sur la perte finale. */
export const ORDRE_APPEL_SURETES: readonly TypeSurete[] = [
  "hypotheque",
  "nantissement_materiel",
  "nantissement_fonds",
  "gage_stocks",
  "caution_dirigeant",
  "garantie_publique",
];

export type EntreesAppelSuretes = {
  readonly entreprise: Entreprise;
  /** Le prêt déchu, tel qu'il est dans `entreprise.prets`. */
  readonly pret: Pret;
  /** Sûretés données à la signature (loans.suretes). */
  readonly suretes: readonly SureteExigee[];
  readonly mois: MoisJeu;
  readonly grandLivre: GrandLivre;
  readonly regles: ReglesSuretes;
};

export type EvenementAppelSurete = {
  readonly type: TypeSurete;
  readonly titre: string;
  readonly message: string;
  /** Prix obtenu (vente) ou somme versée (caution, garant). */
  readonly montantRealise: number;
  /** Part imputée sur la dette de l'entreprise. */
  readonly montantImpute: number;
  /** Perte subie par l'entreprise (décote de la vente forcée). */
  readonly perte: number;
  /** Excédent rendu à l'entreprise quand le prix dépasse ce qui est dû. */
  readonly restitue: number;
  /** Capital restant dû après cette sûreté. */
  readonly resteDuApres: number;
};

export type ResultatAppelSuretes = {
  readonly entreprise: Entreprise;
  readonly grandLivre: GrandLivre;
  /** Écritures passées par l'appel, dans l'ordre. */
  readonly ecritures: readonly EcritureComptable[];
  readonly evenements: readonly EvenementAppelSurete[];
  /** Capital exigible au moment de l'appel. */
  readonly montantExigible: number;
  /** Ce que l'entreprise doit encore au prêteur après l'appel. */
  readonly resteDu: number;
  /** Somme versée à la banque par le garant public (ne réduit pas la dette de l'entreprise). */
  readonly indemniteGarantPublic: number;
  /**
   * Fusion : ce que l'appel a changé aux locaux et aux boutiques, pour que la base l'enregistre
   * (local vendu devenu loué, loyer du matériel vendu puis reloué, loyer des agencements).
   */
  readonly changementsLocaux: readonly ChangementLocalGaranties[];
  readonly changementsPointsDeVente: readonly ChangementPointDeVenteGaranties[];
};

/** Un local touché par l'appel des sûretés (seulement s'il a un identifiant en base). */
export type ChangementLocalGaranties = {
  readonly atelierId: string;
  /** Hypothèque : le local acheté a été vendu, l'acheteur te le loue (null : toujours à toi). */
  readonly devientLoue: {
    readonly loyerMensuel: Centimes;
    readonly chargesMensuelles: Centimes;
    readonly moisSignature: MoisJeu;
  } | null;
  /** Loyer mensuel du matériel vendu puis reloué, à ajouter au local. */
  readonly loyerMaterielAjoute: Centimes;
};

export type ChangementPointDeVenteGaranties = {
  readonly pointDeVenteId: string;
  /** Loyer mensuel des agencements vendus puis reloués, à ajouter au loyer de la boutique. */
  readonly loyerAjoute: Centimes;
};

type Lignes = Array<{ compte: string; sens: "debit" | "credit"; montant: number }>;

function lignesPositives(l: Lignes): LigneEcriture[] {
  return l.filter((x) => x.montant > 0).map((x) => ({ ...x, montant: centimes(x.montant) }));
}

/** Amortissement cumulé d'un local acheté à la fin du mois `mois` (même calcul que la clôture). */
function amortissementLocal(a: NonNullable<Atelier["achat"]>, mois: number): number {
  const n = Math.min(Math.max(mois - a.moisAchat, 0), a.dureeAmortissementMois);
  return Math.round((a.prixAchat * n) / a.dureeAmortissementMois);
}

export function appelerSuretes(e: EntreesAppelSuretes): ResultatAppelSuretes {
  const { pret, mois, regles: r } = e;
  let gl = e.grandLivre;
  for (const c of COMPTES_APPEL_SURETES) if (!(c.numero in gl.comptes)) gl = ajouterCompte(gl, c);

  let ent = e.entreprise;
  const ecritures: EcritureComptable[] = [];
  const evenements: EvenementAppelSurete[] = [];
  const montantExigible = Math.max(0, pret.capitalRestant);
  let reste = montantExigible;
  let tresorerie: number = ent.tresorerie;
  let indemniteGarantPublic = 0;
  const base = `appel_${mois}_${pret.id}`;
  const locaux = new Map<string, { devientLoue: ChangementLocalGaranties["devientLoue"]; loyerMaterielAjoute: number }>();
  const changerLocal = (
    atelierId: string | undefined,
    c: { devientLoue?: ChangementLocalGaranties["devientLoue"]; loyerMateriel?: number },
  ) => {
    if (!atelierId) return;
    const actuel = locaux.get(atelierId) ?? { devientLoue: null, loyerMaterielAjoute: 0 };
    locaux.set(atelierId, {
      devientLoue: c.devientLoue ?? actuel.devientLoue,
      loyerMaterielAjoute: actuel.loyerMaterielAjoute + (c.loyerMateriel ?? 0),
    });
  };
  const boutiques = new Map<string, number>();

  const enr = (suffixe: string, libelle: string, l: Lignes) => {
    const lignes = lignesPositives(l);
    if (lignes.length < 2) return;
    const ecriture: EcritureComptable = { id: `${base}_${suffixe}`, mois, libelle, lignes };
    gl = enregistrer(gl, ecriture);
    ecritures.push(ecriture);
  };
  const evenement = (
    type: TypeSurete,
    message: string,
    v: { realise?: number; impute?: number; perte?: number; restitue?: number },
  ) => {
    evenements.push({
      type,
      titre: `${DESCRIPTION_SURETES[type].nom} appelée`,
      message,
      montantRealise: v.realise ?? 0,
      montantImpute: v.impute ?? 0,
      perte: v.perte ?? 0,
      restitue: v.restitue ?? 0,
      resteDuApres: reste,
    });
  };

  /** Vente forcée d'une immobilisation : sortie du bilan, prix imputé sur la dette, excédent rendu. */
  const cederImmobilisation = (
    suffixe: string,
    libelle: string,
    comptes: { brut: string; amort: string },
    brut: number,
    amort: number,
    decote: number,
    plafond: number,
  ) => {
    const vnc = Math.max(0, brut - amort);
    const prix = Math.floor(vnc * (1 - decote));
    const impute = Math.min(prix, reste, plafond);
    const restitue = prix - impute;
    enr(suffixe, libelle, [
      { compte: comptes.amort, sens: "debit", montant: amort },
      { compte: "675", sens: "debit", montant: vnc },
      { compte: "164", sens: "debit", montant: impute },
      { compte: "512", sens: "debit", montant: restitue },
      { compte: comptes.brut, sens: "credit", montant: brut },
      { compte: "775", sens: "credit", montant: prix },
    ]);
    reste -= impute;
    tresorerie += restitue;
    return { prix, impute, restitue, perte: vnc - prix };
  };

  const parType = new Map<TypeSurete, SureteExigee>();
  for (const s of e.suretes) if (!parType.has(s.type)) parType.set(s.type, s);

  for (const type of ORDRE_APPEL_SURETES) {
    const s = parType.get(type);
    if (!s) continue;
    const plafond = Math.max(0, s.montantCouvert);
    if (reste <= 0 && type !== "garantie_publique") continue;

    if (type === "hypotheque") {
      const index = indexLocalHypotheque(ent.ateliers, pret);
      const atelier = index >= 0 ? ent.ateliers[index] : undefined;
      if (!atelier?.achat) {
        evenement(type, "Le local hypothéqué n'est plus à toi : il n'y a rien à saisir.", {});
        continue;
      }
      const achat = atelier.achat;
      const v = cederImmobilisation(
        `hypotheque${atelier.id ? `_${atelier.id}` : ""}`,
        "Saisie et vente du local hypothéqué",
        { brut: "213", amort: "2813" },
        achat.prixAchat,
        amortissementLocal(achat, mois),
        r.decoteLocal,
        plafond,
      );
      // Simplification du jeu : le local est vendu occupé, l'acquéreur te le loue.
      const { achat: _vendu, ...sansAchat } = atelier;
      const loue: Atelier = {
        ...sansAchat,
        loyerMensuel: centimes(Math.round(v.prix * r.loyerApresCessionLocalRatioMensuel)),
        bail: { depotGarantie: centimes(0), chargesMensuelles: achat.chargesMensuelles, moisSignature: mois, moisFin: null },
      };
      ent = { ...ent, ateliers: ent.ateliers.map((a, i) => (i === index ? loue : a)) };
      changerLocal(atelier.id, {
        devientLoue: { loyerMensuel: loue.loyerMensuel, chargesMensuelles: achat.chargesMensuelles, moisSignature: mois },
      });
      evenement(
        type,
        `Ton local a été vendu aux enchères ${eurosTexte(v.prix)} (perte de ${eurosTexte(v.perte)} sur sa valeur). ${eurosTexte(v.impute)} vont au prêteur${v.restitue > 0 ? `, ${eurosTexte(v.restitue)} te reviennent` : ""}. L'acheteur te le loue désormais ${eurosTexte(loue.loyerMensuel)} par mois.`,
        { realise: v.prix, impute: v.impute, perte: v.perte, restitue: v.restitue },
      );
      continue;
    }

    if (type === "nantissement_materiel" || type === "nantissement_fonds") {
      let total = { prix: 0, impute: 0, restitue: 0, perte: 0 };
      let reloyer = 0;
      let restePlafond = plafond;
      const ateliers = ent.ateliers.map((a, i) => {
        const m = a.materiel;
        if (!m || reste <= 0 || restePlafond <= 0 || m.valeurBrute - m.amortissementsCumules <= 0) return a;
        const v = cederImmobilisation(
          `${type}_materiel_${a.id ?? i}`,
          "Vente forcée du matériel donné en garantie",
          { brut: "2154", amort: "2815" },
          m.valeurBrute,
          m.amortissementsCumules,
          r.decoteMateriel,
          restePlafond,
        );
        restePlafond -= v.impute;
        total = ajouterTotaux(total, v);
        const loyer = Math.round(v.prix * r.loyerApresCessionMaterielRatioMensuel);
        reloyer += loyer;
        changerLocal(a.id, { loyerMateriel: loyer });
        return {
          ...a,
          loyerMensuel: centimes(a.loyerMensuel + loyer),
          materiel: { valeurBrute: centimes(0), amortissementsCumules: centimes(0) },
        };
      });
      ent = { ...ent, ateliers };
      // Le fonds de commerce comprend aussi les agencements des boutiques (C. com. art. L142-2).
      if (type === "nantissement_fonds" && ent.pointsDeVente) {
        const pdvs: PointDeVente[] = ent.pointsDeVente.map((p) => {
          const ag = p.agencement;
          if (reste <= 0 || restePlafond <= 0 || ag.valeurBrute - ag.amortissementsCumules <= 0) return p;
          const v = cederImmobilisation(
            `${type}_agencement_${p.id}`,
            "Vente forcée des agencements de la boutique",
            { brut: "2135", amort: "28135" },
            ag.valeurBrute,
            ag.amortissementsCumules,
            r.decoteMateriel,
            restePlafond,
          );
          restePlafond -= v.impute;
          total = ajouterTotaux(total, v);
          const loyer = Math.round(v.prix * r.loyerApresCessionMaterielRatioMensuel);
          reloyer += loyer;
          boutiques.set(p.id, (boutiques.get(p.id) ?? 0) + loyer);
          return {
            ...p,
            loyerMensuel: centimes(p.loyerMensuel + loyer),
            agencement: { ...ag, valeurBrute: centimes(0), amortissementsCumules: centimes(0) },
          };
        });
        ent = { ...ent, pointsDeVente: pdvs };
      }
      evenement(
        type,
        total.prix > 0
          ? `Ton matériel a été vendu ${eurosTexte(total.prix)} (perte de ${eurosTexte(total.perte)}). ${eurosTexte(total.impute)} vont au prêteur. Un loueur te le loue désormais ${eurosTexte(reloyer)} par mois.`
          : "Il ne reste plus de matériel à vendre : cette garantie ne rapporte rien au prêteur.",
        { realise: total.prix, impute: total.impute, perte: total.perte, restitue: total.restitue },
      );
      continue;
    }

    if (type === "gage_stocks") {
      const v = saisirStocks(ent, Math.min(reste, plafond), r.decoteStocks);
      if (v.valeur <= 0) {
        evenement(type, "Ton stock est vide : il n'y a rien à saisir.", {});
        continue;
      }
      const prix = Math.floor(v.valeur * (1 - r.decoteStocks));
      const impute = Math.min(prix, reste, plafond);
      const restitue = prix - impute;
      enr("gage_stocks", "Réalisation du gage des stocks", [
        { compte: "164", sens: "debit", montant: impute },
        { compte: "512", sens: "debit", montant: restitue },
        { compte: "671", sens: "debit", montant: v.valeur - prix },
        { compte: "31", sens: "credit", montant: v.valeurMatiere },
        { compte: "35", sens: "credit", montant: v.valeurFinis },
      ]);
      reste -= impute;
      tresorerie += restitue;
      ent = v.entreprise;
      evenement(
        type,
        `Le prêteur a fait vendre une partie de ton stock (valeur ${eurosTexte(v.valeur)}) pour ${eurosTexte(prix)}. ${eurosTexte(impute)} vont au prêteur.`,
        { realise: prix, impute, perte: v.valeur - prix, restitue },
      );
      continue;
    }

    if (type === "caution_dirigeant") {
      const paye = Math.min(reste, plafond);
      enr("caution", "Paiement de la caution du dirigeant", [
        { compte: "164", sens: "debit", montant: paye },
        { compte: "455", sens: "credit", montant: paye },
      ]);
      reste -= paye;
      evenement(
        type,
        `Tu as payé ${eurosTexte(paye)} au prêteur sur ton argent personnel. Ta société te doit maintenant cette somme (compte courant d'associé).`,
        { realise: paye, impute: paye },
      );
      continue;
    }

    // Garantie publique : quotité de la perte finale, dans la limite du montant garanti.
    const quotite = pret.capitalInitial > 0 ? Math.min(1, plafond / pret.capitalInitial) : 0;
    indemniteGarantPublic = Math.min(plafond, Math.round(reste * quotite));
    evenement(
      type,
      indemniteGarantPublic > 0
        ? `Le fonds de garantie a remboursé ${eurosTexte(indemniteGarantPublic)} à la banque. Ta dette reste due en entier : cette garantie protège la banque, pas toi.`
        : "Il ne restait plus de perte à couvrir : le fonds de garantie n'a rien versé.",
      { realise: indemniteGarantPublic },
    );
  }

  const prets = ent.prets.map((p) => (p.id === pret.id ? { ...p, capitalRestant: centimes(reste) } : p));
  ent = { ...ent, prets, tresorerie: centimes(tresorerie) };
  return {
    entreprise: ent,
    grandLivre: gl,
    ecritures,
    evenements,
    montantExigible,
    resteDu: reste,
    indemniteGarantPublic,
    changementsLocaux: [...locaux].map(([atelierId, c]) => ({
      atelierId,
      devientLoue: c.devientLoue,
      loyerMaterielAjoute: centimes(c.loyerMaterielAjoute),
    })),
    changementsPointsDeVente: [...boutiques].map(([pointDeVenteId, loyer]) => ({
      pointDeVenteId,
      loyerAjoute: centimes(loyer),
    })),
  };
}

function ajouterTotaux(
  a: { prix: number; impute: number; restitue: number; perte: number },
  b: { prix: number; impute: number; restitue: number; perte: number },
) {
  return { prix: a.prix + b.prix, impute: a.impute + b.impute, restitue: a.restitue + b.restitue, perte: a.perte + b.perte };
}

/** Le local financé par ce prêt (acheté le mois du prêt), sinon le premier local acheté. */
function indexLocalHypotheque(ateliers: readonly Atelier[], pret: Pret): number {
  const finance = ateliers.findIndex((a) => a.achat !== undefined && a.achat.moisAchat === pret.moisDebut);
  if (finance >= 0 && pret.objet === "immobilier") return finance;
  return ateliers.findIndex((a) => a.achat !== undefined);
}

type Saisie = {
  readonly entreprise: Entreprise;
  readonly valeur: number;
  readonly valeurMatiere: number;
  readonly valeurFinis: number;
};

/**
 * Saisit la même part de chaque ligne de stock (atelier et boutiques), juste assez pour que la
 * vente couvre `besoin` après décote. Les valeurs retirées sont celles du bilan (coût moyen).
 */
function saisirStocks(ent: Entreprise, besoin: number, decote: number): Saisie {
  const lignesMat = ent.stocksMatiere;
  const lignesFin = ent.stocksFinis;
  const pdvs = ent.pointsDeVente ?? [];
  const total =
    lignesMat.reduce((s, l) => s + l.valeurTotale, 0) +
    lignesFin.reduce((s, l) => s + l.valeurTotale, 0) +
    pdvs.reduce((s, p) => s + p.stock.reduce((t, l) => t + l.valeurTotale, 0), 0);
  if (total <= 0 || besoin <= 0) return { entreprise: ent, valeur: 0, valeurMatiere: 0, valeurFinis: 0 };
  const cible = decote >= 1 ? total : Math.ceil(besoin / (1 - decote));
  const part = Math.min(1, cible / total);

  let valeurMatiere = 0;
  let valeurFinis = 0;
  const saisir = <L extends LigneStockMatiere | LigneStockFini>(l: L, surFinis: boolean): L => {
    if (l.quantite <= 0 || l.valeurTotale <= 0) return l;
    const qSaisie = part >= 1 ? l.quantite : Math.min(l.quantite, Math.ceil(l.quantite * part));
    const vSaisie = qSaisie >= l.quantite ? l.valeurTotale : Math.round((l.valeurTotale * qSaisie) / l.quantite);
    if (surFinis) valeurFinis += vSaisie;
    else valeurMatiere += vSaisie;
    return { ...l, quantite: l.quantite - qSaisie, valeurTotale: centimes(l.valeurTotale - vSaisie) };
  };
  const stocksMatiere = lignesMat.map((l) => saisir(l, false));
  const stocksFinis = lignesFin.map((l) => saisir(l, true));
  const pointsDeVente = ent.pointsDeVente?.map((p) => ({ ...p, stock: p.stock.map((l) => saisir(l, true)) }));
  const entreprise: Entreprise = {
    ...ent,
    stocksMatiere,
    stocksFinis,
    ...(pointsDeVente ? { pointsDeVente } : {}),
  };
  return { entreprise, valeur: valeurMatiere + valeurFinis, valeurMatiere, valeurFinis };
}

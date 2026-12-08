// Aperçus affichés AVANT de valider un formulaire (vente et prix, production, achats, publicité).
// Tous les montants et toutes les écritures viennent des fonctions pures du moteur
// (@kapital/engine) ; ce fichier ne fait que les appeler et mettre leurs résultats en forme.
// Exception signalée : la publicité, dont l'écriture est passée par la route
// /api/actions/action-marketing elle-même (voir ecritureMarketing).
// Montants en centimes entiers.

import type { Parametres } from "@kapital/content";
import { COMPTE_MARKETING } from "./marketing";
import {
  besoinMatiere,
  centimes,
  cumulVide,
  enregistrer,
  enregistrerVenteDirecte,
  enregistrerVenteRevendeur,
  ErreurCommande,
  ErreurFaconnier,
  ACTIONS_MARKETING,
  fluxMarque,
  fourchetteAlea,
  graine,
  honorairesMarketing,
  verifierActionMarketing,
  type ActionMarketing,
  idEntreprise,
  idFaconnier,
  idFournisseur,
  idMatiere,
  idProduit,
  livrer,
  piecesPermisesParLaMatiere,
  margeRevendeur,
  margeVenteDirecte,
  moisJeu,
  passerCommande,
  passerOrdreFaconnier,
  planComptableV1,
  prixHtDepuisTtc,
  simulerPas,
  type CoefficientsMarketing,
  type EcritureComptable,
  type Entreprise,
  type GrandLivre,
} from "@kapital/engine";
import type { LigneEcriture } from "../../../noyau/interface/ui/calculs";
import { formaterEuros } from "./formatage";
import { delaiReel, versQuand } from "./cadre";

export type Refus = { readonly ok: false; readonly message: string };

/** Lignes d'une écriture du moteur, au format du composant EcritureComptable. */
export function versLignes(e: EcritureComptable): LigneEcriture[] {
  return e.lignes.map((l) =>
    l.sens === "debit" ? { compte: l.compte, debit: l.montant } : { compte: l.compte, credit: l.montant },
  );
}

function derniere(gl: GrandLivre): EcritureComptable {
  const e = gl.ecritures[gl.ecritures.length - 1];
  if (!e) throw new Error("Aucune écriture passée.");
  return e;
}

function valeurParam(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new Error(`Paramètre manquant : ${cle}`);
  return p.valeur;
}

function entier(n: number): boolean {
  return Number.isInteger(n) && n > 0;
}

/**
 * Fait passer au moteur un pas « à vide » ne contenant qu'une livraison, et rend
 * les écritures qu'il passe : c'est exactement ce que le serveur enregistrera
 * quand la livraison arrivera (orchestrateur → simulerPas → avancerFlux).
 */
function ecrituresDuMoteurPourLivraison(
  params: Parametres,
  mois: number,
  livraison:
    | { type: "matiere"; matiere: string; quantite: number; prixUnitaire: number }
    | {
        type: "faconnier";
        produit: string;
        quantite: number;
        prixFaconParPiece: number;
        /** Matière prise dans le stock du joueur (null : le façonnier fournit tout). */
        matiere?: MatiereDuJoueur | null;
      },
): EcritureComptable[] {
  const matiere = livraison.type === "faconnier" ? (livraison.matiere ?? null) : null;
  const idMat = idMatiere("apercu_matiere");
  const bacASable: Entreprise = {
    id: idEntreprise("apercu"),
    nom: "Aperçu",
    gamme: "entree",
    etape: 0,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(0),
    stocksMatiere: matiere?.stock
      ? [{ matiere: idMat, quantite: matiere.stock.quantite, valeurTotale: centimes(matiere.stock.valeurTotale) }]
      : [],
    stocksFinis: [],
    salaries: [],
    ateliers: [],
    marque: { notoriete: 0, desirabilite: 0 },
    prets: [],
    catalogue: [],
  };
  const m = moisJeu(mois);
  const r = simulerPas(
    bacASable,
    cumulVide(m, centimes(0)),
    {
      livraisonsMatiere:
        livraison.type === "matiere"
          ? [
              {
                id: "apercu",
                matiere: idMatiere(livraison.matiere),
                quantite: livraison.quantite,
                prixUnitaire: centimes(livraison.prixUnitaire),
                // Comme le serveur (stockageSupabase.chargerLivraisons) : fournisseurs à crédit.
                modePaiement: "credit",
              },
            ]
          : [],
      livraisonsFaconniers:
        livraison.type === "faconnier"
          ? [
              {
                id: "apercu",
                produit: idProduit(livraison.produit),
                quantite: livraison.quantite,
                prixFaconParPiece: centimes(livraison.prixFaconParPiece),
                // Matière du joueur : sortie du stock 31 au coût moyen, chute comprise (moteur/flux.ts).
                matiereDuJoueur: matiere
                  ? {
                      matiere: idMat,
                      consommationParPiece: matiere.consommationParPiece,
                      fournituresParPiece: centimes(matiere.fournituresParPiece),
                      tempsStandardMinutes: 0,
                    }
                  : null,
              },
            ]
          : [],
      depensesMarketing: [],
      creancesAEncaisser: [],
    },
    null,
    {
      mois: m,
      smicHoraireBrut: centimes(0),
      tauxEstrAnnuel: 0,
      prixElectriciteParKwh: centimes(0),
      coursCotonParKg: centimes(0),
      inflationMensuelle: 0,
    },
    params,
    graine(1),
    m,
    0,
  );
  return [...r.ecrituresDuPas];
}

/* ------------------------------------------------------------ Vente et prix */

export type ApercuVente = {
  readonly ok: true;
  readonly prixHt: number;
  readonly tva: number;
  readonly margeDirecte: number;
  /** Marge rapportée au prix HT, entre -∞ et 1. */
  readonly tauxMargeDirecte: number;
  readonly margeRevendeur: number;
  readonly tauxMargeRevendeur: number;
  /** Écriture d'une pièce vendue en direct, telle que le moteur la passe. */
  readonly ecritureDirecte: LigneEcriture[];
  /** Écriture d'une pièce vendue à un revendeur, au prix HT saisi plus la TVA (payée plus tard : compte 411, TTC). */
  readonly ecritureRevendeur: LigneEcriture[];
};

export function apercuVente(e: {
  produit: string;
  prixTtc: number;
  prixGrosHt: number;
  coutRevient: number;
  params: Parametres;
  mois: number;
}): ApercuVente | Refus {
  if (!entier(e.prixTtc) || !entier(e.prixGrosHt)) {
    return { ok: false, message: "Les prix doivent être des montants positifs." };
  }
  if (!entier(e.coutRevient)) {
    return { ok: false, message: "Coût de revient inconnu : produis ou commande d'abord ce produit." };
  }
  const tauxTva = valeurParam(e.params, "tva_standard");
  const tauxRetour = valeurParam(e.params, "taux_retour_vente_en_ligne");
  const coutRetour = centimes(Math.round(valeurParam(e.params, "cout_traitement_retour")));
  const prixTtc = centimes(e.prixTtc);
  const cout = centimes(e.coutRevient);
  const prixHt = prixHtDepuisTtc(prixTtc, tauxTva);
  const md = margeVenteDirecte({
    prixTtcUnitaire: prixTtc,
    coutRevientUnitaire: cout,
    tauxTva,
    tauxRetour,
    coutTraitementRetourUnitaire: coutRetour,
  });
  const mr = margeRevendeur({ prixGrosHtUnitaire: centimes(e.prixGrosHt), coutRevientUnitaire: cout });
  const mois = moisJeu(e.mois);
  const directe = derniere(
    enregistrerVenteDirecte(planComptableV1(), {
      idEcriture: "apercu_directe",
      mois,
      produit: idProduit(e.produit),
      quantite: 1,
      prixTtcUnitaire: prixTtc,
      coutRevientUnitaire: cout,
      tauxTva,
    }),
  );
  const revendeur = derniere(
    enregistrerVenteRevendeur(planComptableV1(), {
      idEcriture: "apercu_revendeur",
      mois,
      produit: idProduit(e.produit),
      quantite: 1,
      prixGrosHtUnitaire: centimes(e.prixGrosHt),
      coutRevientUnitaire: cout,
      tauxTva,
    }),
  );
  return {
    ok: true,
    prixHt,
    tva: prixTtc - prixHt,
    margeDirecte: md,
    tauxMargeDirecte: prixHt > 0 ? md / prixHt : 0,
    margeRevendeur: mr,
    tauxMargeRevendeur: e.prixGrosHt > 0 ? mr / e.prixGrosHt : 0,
    ecritureDirecte: versLignes(directe),
    ecritureRevendeur: versLignes(revendeur),
  };
}

/* ------------------------------------------------------------------ Achats */

export type ApercuCommandeMatiere = {
  readonly ok: true;
  readonly total: number;
  /** Instant de livraison prévu (ms) : commande + délai du fournisseur, en heures réelles. */
  readonly instantLivraisonMs: number;
  /** Mois de jeu de la livraison (celui de l'écriture 31 / 401). */
  readonly moisLivraison: number;
  readonly delaiHeures: number;
  /** Écriture que le moteur passera à la livraison (rien n'est écrit à la commande). */
  readonly ecritureLivraison: LigneEcriture[];
};

export function apercuCommandeMatiere(e: {
  fournisseur: { id: string; nom: string; delaiHeures: number; minimumCommande: number };
  matiere: string;
  prixUnitaire: number;
  quantite: number;
  /** Instant de la commande (ms) : maintenant. */
  instantCommandeMs: number;
  params: Parametres;
}): ApercuCommandeMatiere | Refus {
  if (!Number.isFinite(e.quantite) || e.quantite <= 0) {
    return { ok: false, message: "Indique une quantité positive." };
  }
  if (e.quantite < e.fournisseur.minimumCommande) {
    return {
      ok: false,
      message: `${e.fournisseur.nom} n'accepte pas moins de ${e.fournisseur.minimumCommande} unités par commande.`,
    };
  }
  try {
    const commande = passerCommande({
      id: "apercu",
      entreprise: idEntreprise("apercu"),
      fournisseur: {
        id: idFournisseur(e.fournisseur.id),
        nom: e.fournisseur.nom,
        qualite: 0,
        delaiHeures: e.fournisseur.delaiHeures,
        fiabilite: 1,
        minimumCommande: e.fournisseur.minimumCommande,
        delaiPaiementMois: 0,
      },
      catalogue: {
        fournisseur: idFournisseur(e.fournisseur.id),
        lignes: [{ matiere: idMatiere(e.matiere), prix: centimes(e.prixUnitaire) }],
      },
      matiere: idMatiere(e.matiere),
      quantite: e.quantite,
      instantCommandeMs: e.instantCommandeMs,
    });
    // Contrôle croisé : la fonction de livraison du module achats et le pas du moteur
    // (ce que le serveur exécute) doivent donner le même montant.
    const total = derniere(livrer(planComptableV1(), commande).grandLivre).lignes[0]!.montant;
    const ecritures = ecrituresDuMoteurPourLivraison(e.params, commande.moisLivraisonPrevu, {
      type: "matiere",
      matiere: e.matiere,
      quantite: e.quantite,
      prixUnitaire: e.prixUnitaire,
    });
    const ecriture = ecritures[0];
    if (!ecriture) return { ok: false, message: "Le moteur n'a pas pu calculer la livraison." };
    return {
      ok: true,
      total,
      instantLivraisonMs: commande.instantLivraisonPrevuMs,
      moisLivraison: commande.moisLivraisonPrevu,
      delaiHeures: e.fournisseur.delaiHeures,
      ecritureLivraison: versLignes(ecriture),
    };
  } catch (err) {
    if (err instanceof ErreurCommande) return { ok: false, message: "Commande impossible avec ces valeurs." };
    throw err;
  }
}

/* -------------------------------------------------------------- Production */

/** Nomenclature du produit et stock de sa matière chez le joueur. */
export type MatiereDuJoueur = {
  readonly consommationParPiece: number;
  readonly fournituresParPiece: number;
  readonly stock: { readonly quantite: number; readonly valeurTotale: number } | null;
};

export type ApercuFaconnier = {
  readonly ok: true;
  readonly prixParPiece: number;
  /** Coût complet d'une pièce livrée (débit 35 ÷ quantité), calculé par le moteur. */
  readonly coutParPiece: number;
  readonly total: number;
  /** Instant de livraison prévu (ms) : commande + délai du façonnier, en heures réelles. */
  readonly instantLivraisonMs: number;
  readonly moisLivraison: number;
  readonly ecritureLivraison: LigneEcriture[];
  /** Marge par pièce vendue en direct au prix actuel (null si pas de prix). */
  readonly margeParPiece: number | null;
};

export function apercuFaconnier(e: {
  /** `delaiHeures` : délai du façonnier ; pour le grossiste, grossiste_delai_minutes ÷ 60. */
  faconnier: { id: string; nom: string; pays: string; delaiHeures: number; minimumCommande: number };
  produit: string;
  prixParPiece: number;
  quantite: number;
  /** Instant de la commande (ms) : maintenant. */
  instantCommandeMs: number;
  prixVenteTtc: number | null;
  params: Parametres;
  /** Matière du joueur ; absente ou null pour le grossiste, qui fournit tout. */
  matiere?: MatiereDuJoueur | null;
}): ApercuFaconnier | Refus {
  if (e.matiere) {
    const tauxChute = valeurParam(e.params, "taux_chute_matiere_defaut");
    const fiche = {
      matiere: idMatiere("apercu_matiere"),
      consommationParPiece: e.matiere.consommationParPiece,
      fournituresParPiece: centimes(e.matiere.fournituresParPiece),
      tempsStandardMinutes: 0,
    };
    const besoin = besoinMatiere(e.quantite, fiche, tauxChute);
    if (!e.matiere.stock || e.matiere.stock.quantite < besoin) {
      return {
        ok: false,
        message: `Le façonnier travaille avec ta matière : il en faut ${besoin.toLocaleString("fr-FR")} unités (chutes comprises), tu en as ${(e.matiere.stock?.quantite ?? 0).toLocaleString("fr-FR")}. Commande-la d'abord (écran Achats).`,
      };
    }
  }
  if (!entier(e.quantite)) return { ok: false, message: "Indique un nombre entier de pièces." };
  if (e.quantite < e.faconnier.minimumCommande) {
    return {
      ok: false,
      message: `${e.faconnier.nom} ne travaille pas pour moins de ${e.faconnier.minimumCommande} pièces.`,
    };
  }
  try {
    const ordre = passerOrdreFaconnier({
      id: "apercu",
      entreprise: idEntreprise("apercu"),
      faconnier: {
        id: idFaconnier(e.faconnier.id),
        nom: e.faconnier.nom,
        pays: e.faconnier.pays,
        delaiHeures: e.faconnier.delaiHeures,
        fiabilite: 1,
        minimumCommande: e.faconnier.minimumCommande,
        delaiPaiementMois: 0,
        prix: [{ produit: idProduit(e.produit), prixParPiece: centimes(e.prixParPiece) }],
      },
      produit: idProduit(e.produit),
      quantite: e.quantite,
      instantCommandeMs: e.instantCommandeMs,
    });
    const ecriture = ecrituresDuMoteurPourLivraison(e.params, ordre.moisLivraisonPrevu, {
      type: "faconnier",
      produit: e.produit,
      quantite: e.quantite,
      prixFaconParPiece: ordre.prixFaconParPiece,
      matiere: e.matiere ?? null,
    })[0];
    if (!ecriture) return { ok: false, message: "Le moteur n'a pas pu calculer la livraison." };
    const debitStock = ecriture.lignes.filter((l) => l.compte === "35" && l.sens === "debit").reduce((x, l) => x + l.montant, 0);
    const coutParPiece = Math.round(debitStock / e.quantite);
    const margeParPiece =
      e.prixVenteTtc && e.prixVenteTtc > 0
        ? margeVenteDirecte({
            prixTtcUnitaire: centimes(e.prixVenteTtc),
            coutRevientUnitaire: centimes(coutParPiece),
            tauxTva: valeurParam(e.params, "tva_standard"),
            tauxRetour: valeurParam(e.params, "taux_retour_vente_en_ligne"),
            coutTraitementRetourUnitaire: centimes(Math.round(valeurParam(e.params, "cout_traitement_retour"))),
          })
        : null;
    return {
      ok: true,
      prixParPiece: ordre.prixFaconParPiece,
      coutParPiece,
      total: ordre.prixFaconParPiece * ordre.quantite,
      instantLivraisonMs: ordre.instantLivraisonPrevuMs,
      moisLivraison: ordre.moisLivraisonPrevu,
      ecritureLivraison: versLignes(ecriture),
      margeParPiece,
    };
  } catch (err) {
    if (err instanceof ErreurFaconnier) return { ok: false, message: "Commande impossible chez ce façonnier." };
    throw err;
  }
}

/* --------------------------------------------------------------- Publicité */

export type TypeActionMarketing = ActionMarketing;

type Jauges = { readonly notoriete: number; readonly desirabilite: number };

export type ApercuMarketing = {
  readonly ok: true;
  /** Marque après l'action, à l'effet moyen (aléa = 1). */
  readonly apres: Jauges;
  /** Marque après l'action dans le pire et le meilleur cas de l'aléa (égales à `apres` sans aléa). */
  readonly apresMin: Jauges;
  readonly apresMax: Jauges;
  /** Fourchette de l'aléa : {1, 1} pour une action sans aléa. */
  readonly alea: { readonly min: number; readonly max: number };
  /** Agence : honoraires prélevés sur le budget (centimes), 0 sinon. */
  readonly honoraires: number;
  /** Réseaux sociaux : nombre d'affichages achetés, au coût pour mille des paramètres. */
  readonly affichages: number | null;
  readonly tresorerieApres: number;
  readonly ecriture: LigneEcriture[];
};

/**
 * Écriture que la route /api/actions/action-marketing passe au moment de l'action :
 * charge au compte de publicité (623, COMPTE_MARKETING, le même que la route) au débit, banque 512 au crédit. Elle est vérifiée par le moteur
 * (enregistrer refuse une écriture déséquilibrée ou un compte inconnu).
 */
export function ecritureMarketing(montant: number): LigneEcriture[] {
  const gl = enregistrer(planComptableV1(), {
    id: "apercu_marketing",
    mois: moisJeu(0),
    libelle: "Marketing",
    lignes: [
      { compte: COMPTE_MARKETING, sens: "debit", montant: centimes(montant) },
      { compte: "512", sens: "credit", montant: centimes(montant) },
    ],
  });
  return versLignes(derniere(gl));
}

/** Marque juste après l'action (la route l'applique tout de suite, sans décroissance : durée 0). */
function marqueApres(marque: Jauges, action: ActionMarketing, montant: number, alea: number, c: CoefficientsMarketing): Jauges {
  return fluxMarque(marque, 0, [{ action, montant: centimes(montant), alea }], c);
}

export function apercuMarketing(e: {
  action: TypeActionMarketing;
  montant: number;
  tresorerie: number;
  marque: { notoriete: number; desirabilite: number };
  coefficients: CoefficientsMarketing;
  /** Étape de la société (étape effective) : l'affichage dans le métro en dépend. */
  etape: number;
}): ApercuMarketing | Refus {
  if (!entier(e.montant)) return { ok: false, message: "Indique un montant positif." };
  // Mêmes règles que la route et le serveur : montant minimum de l'action, étape.
  const regles = verifierActionMarketing({ action: e.action, montant: e.montant, etape: e.etape, coefficients: e.coefficients });
  if (!regles.ok) return { ok: false, message: regles.message };
  if (e.montant > e.tresorerie) {
    return {
      ok: false,
      message: `Trésorerie insuffisante : il te manque ${formaterEuros(e.montant - e.tresorerie)} €.`,
    };
  }
  const alea = fourchetteAlea(e.action, e.coefficients);
  const cpm = e.coefficients.actions[e.action].coutPourMilleAffichages;
  return {
    ok: true,
    apres: marqueApres(e.marque, e.action, e.montant, 1, e.coefficients),
    apresMin: marqueApres(e.marque, e.action, e.montant, alea.min, e.coefficients),
    apresMax: marqueApres(e.marque, e.action, e.montant, alea.max, e.coefficients),
    alea,
    honoraires: honorairesMarketing(e.action, centimes(e.montant), e.coefficients),
    affichages: cpm ? Math.floor((e.montant / cpm) * 1000) : null,
    tresorerieApres: e.tresorerie - e.montant,
    ecriture: ecritureMarketing(e.montant),
  };
}

export type EffetTuileMarketing = {
  readonly notoriete: number;
  readonly desirabilite: number;
  /** Influenceur : écarts dans le pire et le meilleur cas de l'aléa, [min, max]. */
  readonly fourchette?: {
    readonly notoriete: readonly [number, number];
    readonly desirabilite: readonly [number, number];
  };
  /** Le budget est sous le minimum de l'action (l'effet affiché est celui du minimum). */
  readonly sousMinimum?: true;
};

/**
 * Écart attendu sur chaque jauge pour chaque action, au budget donné (moteur : fluxMarque).
 * Sous le minimum d'une action, l'écart est celui du minimum, et la tuile le signale.
 */
export function effetsMarketing(e: {
  montant: number;
  marque: { notoriete: number; desirabilite: number };
  coefficients: CoefficientsMarketing;
}): Record<TypeActionMarketing, EffetTuileMarketing> {
  const sortie = {} as Record<TypeActionMarketing, EffetTuileMarketing>;
  for (const action of ACTIONS_MARKETING) {
    if (!entier(e.montant)) {
      sortie[action] = { notoriete: 0, desirabilite: 0 };
      continue;
    }
    const minimum = e.coefficients.actions[action].montantMinimum;
    const montant = Math.max(e.montant, minimum);
    const ecart = (alea: number) => {
      const apres = marqueApres(e.marque, action, montant, alea, e.coefficients);
      return { notoriete: apres.notoriete - e.marque.notoriete, desirabilite: apres.desirabilite - e.marque.desirabilite };
    };
    const f = fourchetteAlea(action, e.coefficients);
    const bas = ecart(f.min);
    const haut = ecart(f.max);
    sortie[action] = {
      ...ecart(1),
      ...(f.min < f.max
        ? {
            fourchette: {
              notoriete: [bas.notoriete, haut.notoriete] as const,
              desirabilite: [bas.desirabilite, haut.desirabilite] as const,
            },
          }
        : {}),
      ...(e.montant < minimum ? { sousMinimum: true as const } : {}),
    };
  }
  return sortie;
}

/* -------------------------------------------------------- Bornes de curseur */

/**
 * Bornes d'un curseur de quantité : du minimum imposé (au moins 1) au plus grand
 * plafond tiré des données (trésorerie / prix, stock de matière…), jamais sous le minimum.
 */
export function bornesQuantite(e: { minimum: number; plafonds: readonly number[] }): { min: number; max: number } {
  const min = Math.max(1, Math.floor(e.minimum));
  const valides = e.plafonds.filter((p) => Number.isFinite(p)).map((p) => Math.floor(p));
  return { min, max: Math.max(min, ...valides) };
}

/* ------------------------------------------------------------------ Délais */

// Délais de livraison en heures réelles (décision du 26 novembre 2026) : l'horloge du jeu
// est l'horloge réelle, une commande passée à 10 h 21 chez un fournisseur à 2 h arrive vers 12 h 21.
const MS_PAR_HEURE = 3_600_000;

/** Durée d'un délai en heures réelles : « 2 h », « 30 min », « 1 h 30 ». */
export function texteDuree(heures: number): string {
  return delaiReel(Math.round(heures * MS_PAR_HEURE)).replace(/^dans /, "");
}

/** Délai d'un fournisseur ou d'un façonnier, en heures réelles : « livré dans 2 h », « livré dans 30 min ». */
export function texteDelai(heures: number): string {
  return `livré dans ${texteDuree(heures)}`;
}

/** Heure de livraison prévue : « livré vers 12 h 21 (dans 2 h) », avec le jour s'il change. */
export function texteLivraison(instantLivraisonMs: number, maintenantMs: number): string {
  return `livré ${versQuand(instantLivraisonMs, maintenantMs)}`;
}

/* ---------------------------------------------------------- Atelier propre */

export type ApercuAtelier = {
  readonly ok: true;
  /** Pièces que la matière du produit en stock permet de fabriquer (règle du moteur, chute comprise). */
  readonly piecesCouvertes: number;
  readonly valeurMatiere: number;
  readonly valeurFournitures: number;
  readonly ecritureFabrication: LigneEcriture[];
};

/**
 * Aperçu d'une fabrication en atelier, avec les fonctions du moteur (moteur/fabrication.ts) :
 * la matière du produit sort du stock au coût moyen (pièces × consommation × (1 + chute)),
 * les fournitures sont payées comptant. Débit 35, crédit 31 et 512, comme moteur/flux.ts.
 */
export function apercuAtelier(e: {
  quantite: number;
  /** Nomenclature du produit (null si le catalogue ne la donne pas). */
  fiche: { consommationParPiece: number; fournituresParPiece: number } | null;
  /** Stock de LA matière du produit, ou null. */
  stockMatiere: { quantite: number; valeurTotale: number } | null;
  tauxChute: number;
}): ApercuAtelier | Refus {
  if (!entier(e.quantite)) return { ok: false, message: "Indique un nombre entier de pièces." };
  if (!e.fiche) return { ok: false, message: "La fiche de fabrication de ce produit est introuvable." };
  const stock = e.stockMatiere;
  if (!stock || stock.quantite <= 0 || stock.valeurTotale <= 0) {
    return { ok: false, message: "Tu n'as pas la matière de ce produit en stock : commande-la d'abord (écran Achats)." };
  }
  const fiche = {
    matiere: idMatiere("apercu"),
    consommationParPiece: e.fiche.consommationParPiece,
    fournituresParPiece: centimes(e.fiche.fournituresParPiece),
    tempsStandardMinutes: 0,
  };
  const pieces = Math.min(e.quantite, piecesPermisesParLaMatiere(stock.quantite, fiche, e.tauxChute));
  if (pieces <= 0) return { ok: false, message: "Pas assez de matière pour fabriquer une seule pièce." };
  const valeurMatiere = Math.round((stock.valeurTotale / stock.quantite) * besoinMatiere(pieces, fiche, e.tauxChute));
  if (valeurMatiere <= 0) return { ok: false, message: "Pas assez de matière pour fabriquer." };
  const valeurFournitures = pieces * e.fiche.fournituresParPiece;
  const gl = enregistrer(planComptableV1(), {
    id: "apercu_atelier",
    mois: moisJeu(0),
    libelle: "Production atelier",
    lignes: [
      { compte: "35", sens: "debit", montant: centimes(valeurMatiere + valeurFournitures) },
      { compte: "31", sens: "credit", montant: centimes(valeurMatiere) },
      ...(valeurFournitures > 0 ? [{ compte: "512", sens: "credit" as const, montant: centimes(valeurFournitures) }] : []),
    ],
  });
  return { ok: true, piecesCouvertes: pieces, valeurMatiere, valeurFournitures, ecritureFabrication: versLignes(derniere(gl)) };
}

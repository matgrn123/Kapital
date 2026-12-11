import type { Parametres } from "@kapital/content";
import type { CoefficientsMarketing, DepenseMarketing, EtatJauges } from "./types.js";
import { effetAction, retrouverNotoriete } from "./jauges.js";

// Suivi de la marque (tickets « Notoriété » et « Désirabilité » de la carte vierge, 8 déc. 2026) :
// - le joueur ne voit ses jauges qu'à une tranche près, tant qu'il n'a pas d'étude de marché ;
// - l'historique des 12 derniers mois est recalculé à rebours depuis l'état actuel et les actions ;
// - les promotions trop fréquentes coûtent des points de désirabilité en plus.
// Fonctions pures : tous les chiffres viennent des paramètres.

export type ReglesSuiviMarque = {
  /** Largeur d'une tranche d'estimation, en points de jauge (10 : « entre 30 et 40 »). */
  readonly largeurTranche: number;
  /** Nombre de mois de jeu sur lesquels on compte les promotions, mois en cours compris. */
  readonly fenetrePromotionsMois: number;
  /** Nombre de promotions autorisées sur la fenêtre sans malus. */
  readonly seuilPromotions: number;
  /** Points de désirabilité perdus en plus par promotion au-delà du seuil. */
  readonly malusDesirabilitePromotion: number;
};

export function reglesSuiviMarqueDepuisParametres(params: Parametres): ReglesSuiviMarque {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  const largeurTranche = lire("marketing_estimation_largeur_tranche");
  if (!(largeurTranche > 0 && largeurTranche <= 100)) {
    throw new Error(`marketing_estimation_largeur_tranche doit être entre 0 (exclu) et 100, reçu ${largeurTranche}.`);
  }
  const entierPositif = (cle: string): number => {
    const n = lire(cle);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${cle} doit être un entier positif, reçu ${n}.`);
    return n;
  };
  return {
    largeurTranche,
    fenetrePromotionsMois: Math.max(1, entierPositif("marketing_promotions_fenetre_mois")),
    seuilPromotions: entierPositif("marketing_promotions_seuil_fenetre"),
    malusDesirabilitePromotion: lire("marketing_malus_desirabilite_promotion_excessive"),
  };
}

function borner(x: number): number {
  return Math.max(0, Math.min(100, x));
}

export type EstimationJauge = { readonly min: number; readonly max: number; readonly milieu: number };

/** Tranche qui contient la valeur : 34,2 → entre 30 et 40. 100 tombe dans la dernière tranche. */
export function estimationJauge(valeur: number, r: ReglesSuiviMarque): EstimationJauge {
  const l = r.largeurTranche;
  const v = borner(valeur);
  const min = Math.min(Math.floor(v / l) * l, Math.max(0, 100 - l));
  const max = Math.min(100, min + l);
  return { min, max, milieu: (min + max) / 2 };
}

/**
 * Malus de désirabilité d'une nouvelle promotion, sachant combien de promotions ont déjà été
 * faites sur la fenêtre (mois en cours compris, sans compter la nouvelle).
 */
export function malusPromotionExcessive(promotionsDejaFaites: number, r: ReglesSuiviMarque): number {
  if (!Number.isInteger(promotionsDejaFaites) || promotionsDejaFaites < 0) {
    throw new Error(`Nombre de promotions invalide : ${promotionsDejaFaites}.`);
  }
  return promotionsDejaFaites + 1 > r.seuilPromotions ? r.malusDesirabilitePromotion : 0;
}

export type PointHistorique = { readonly mois: number; readonly notoriete: number; readonly desirabilite: number };

/**
 * Historique des jauges, du plus ancien au mois en cours (au plus `nbMois` points, jamais avant le
 * mois 0). Recalculé à rebours : la valeur de fin d'un mois moins l'effet de ses actions, divisée par
 * la décroissance d'un mois, donne la fin du mois d'avant. C'est une estimation (l'aléa des
 * influenceurs et les bornes 0 à 100 ne se défont pas exactement).
 */
export function historiqueMarque(
  actuel: EtatJauges,
  moisCourant: number,
  depensesParMois: ReadonlyMap<number, readonly DepenseMarketing[]>,
  nbMois: number,
  c: CoefficientsMarketing,
): PointHistorique[] {
  const points: PointHistorique[] = [];
  let noto = borner(actuel.notoriete);
  let desi = borner(actuel.desirabilite);
  const plusAncien = Math.max(0, moisCourant - nbMois + 1);
  for (let m = moisCourant; m >= plusAncien; m--) {
    points.push({ mois: m, notoriete: noto, desirabilite: desi });
    let effetNoto = 0;
    let effetDesi = 0;
    for (const d of depensesParMois.get(m) ?? []) {
      const e = effetAction(d, c);
      effetNoto += e.deltaNotoriete;
      effetDesi += e.deltaDesirabilite;
    }
    noto = borner(retrouverNotoriete(Math.max(0, noto - effetNoto), 1, c));
    desi = borner((desi - effetDesi) / Math.exp(-c.decroissanceDesirabilite));
  }
  return points.reverse();
}

export type Tendance = "hausse" | "baisse" | "stable";

/** Sens de variation d'une jauge sur le mois, avec une marge d'un point pour « stable ». */
export function tendance(maintenant: number, avant: number): Tendance {
  const ecart = maintenant - avant;
  if (ecart >= 1) return "hausse";
  if (ecart <= -1) return "baisse";
  return "stable";
}

import type { Entreprise } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { SureteExigee, TypeCovenant, TypeSurete } from "../types.js";

// Chantier D : ce que l'entreprise peut donner en garantie, et ce qu'une sûreté engage
// aujourd'hui. Fonctions pures, utilisables par le chantier C pour remplir ContexteSuretes.

export type ValeursGageables = {
  /** Stocks de matière et de produits finis, atelier et boutiques (valeur au bilan). */
  readonly valeurStocks: Centimes;
  /** Valeur nette du matériel des ateliers et des agencements des boutiques. */
  readonly valeurMateriel: Centimes;
  /** Valeur nette comptable des locaux achetés à la fin du mois `mois`. */
  readonly valeurLocauxPossedes: Centimes;
};

export function valeursPourSuretes(e: Entreprise, mois: number): ValeursGageables {
  const stocks =
    e.stocksMatiere.reduce((s, l) => s + l.valeurTotale, 0) +
    e.stocksFinis.reduce((s, l) => s + l.valeurTotale, 0) +
    (e.pointsDeVente ?? []).reduce((s, p) => s + p.stock.reduce((t, l) => t + l.valeurTotale, 0), 0);
  let materiel = 0;
  let locaux = 0;
  for (const a of e.ateliers) {
    if (a.materiel) materiel += Math.max(0, a.materiel.valeurBrute - a.materiel.amortissementsCumules);
    if (a.achat) {
      const n = Math.min(Math.max(mois - a.achat.moisAchat, 0), a.achat.dureeAmortissementMois);
      locaux += a.achat.prixAchat - Math.round((a.achat.prixAchat * n) / a.achat.dureeAmortissementMois);
    }
  }
  for (const p of e.pointsDeVente ?? []) {
    materiel += Math.max(0, p.agencement.valeurBrute - p.agencement.amortissementsCumules);
  }
  return {
    valeurStocks: centimes(Math.max(0, stocks)),
    valeurMateriel: centimes(Math.max(0, materiel)),
    valeurLocauxPossedes: centimes(Math.max(0, locaux)),
  };
}

/** Ce qu'une sûreté engage aujourd'hui : son montant garanti, dans la limite de ce qui reste dû. */
export function expositionSurete(s: SureteExigee, capitalRestant: number): number {
  return Math.max(0, Math.min(s.montantCouvert, capitalRestant));
}

const TYPES_SURETES: readonly TypeSurete[] = [
  "caution_dirigeant",
  "nantissement_fonds",
  "nantissement_materiel",
  "gage_stocks",
  "hypotheque",
  "garantie_publique",
];
const TYPES_COVENANTS: readonly TypeCovenant[] = ["dette_sur_ebe_max", "dette_sur_fonds_propres_max", "tresorerie_min"];

const entierPositifOuNul = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0;

/**
 * Lit les sûretés stockées en base (loans.suretes, jsonb) : ce qui n'a pas la bonne forme est
 * écarté, pour qu'une donnée abîmée n'empêche jamais d'afficher la page.
 */
export function lireSuretesStockees(brut: unknown): readonly SureteExigee[] {
  if (!Array.isArray(brut)) return [];
  const r: SureteExigee[] = [];
  for (const x of brut) {
    if (typeof x !== "object" || x === null) continue;
    const o = x as Record<string, unknown>;
    if (!TYPES_SURETES.includes(o.type as TypeSurete)) continue;
    if (!entierPositifOuNul(o.montantCouvert) || !entierPositifOuNul(o.cout ?? 0)) continue;
    const baisse = typeof o.baisseTaux === "number" && Number.isFinite(o.baisseTaux) ? o.baisseTaux : 0;
    r.push({
      type: o.type as TypeSurete,
      obligatoire: o.obligatoire === true,
      baisseTaux: baisse,
      montantCouvert: centimes(o.montantCouvert),
      cout: centimes((o.cout as number | undefined) ?? 0),
    });
  }
  return r;
}

/** Même chose pour les covenants (loans.covenants, jsonb). */
export function lireCovenantsStockes(brut: unknown): readonly { type: TypeCovenant; seuil: number }[] {
  if (!Array.isArray(brut)) return [];
  const r: { type: TypeCovenant; seuil: number }[] = [];
  for (const x of brut) {
    if (typeof x !== "object" || x === null) continue;
    const o = x as Record<string, unknown>;
    if (!TYPES_COVENANTS.includes(o.type as TypeCovenant)) continue;
    if (typeof o.seuil !== "number" || !Number.isFinite(o.seuil) || o.seuil < 0) continue;
    r.push({ type: o.type as TypeCovenant, seuil: o.seuil });
  }
  return r;
}

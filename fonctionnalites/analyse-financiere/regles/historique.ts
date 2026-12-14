import { calculerRatios, type Ratios } from "./ratios";
import type { ChiffresExercice } from "./types";

// Historique des ratios sur plusieurs exercices, avec la tendance de chacun.
// Fonction pure. La tendance indique seulement un sens (hausse / baisse / stable), jamais
// un jugement : pour la dette nette / EBITDA ou la dilution, une hausse n'est pas « bonne ».

export type FormatRatio = "pct" | "mult" | "eur";

export const RATIOS_HISTORIQUE: ReadonlyArray<{ cle: keyof Ratios; libelle: string; format: FormatRatio }> = [
  { cle: "croissanceCa", libelle: "Croissance du CA", format: "pct" },
  { cle: "margeOperationnelle", libelle: "Marge opérationnelle", format: "pct" },
  { cle: "margeNette", libelle: "Marge nette", format: "pct" },
  { cle: "roce", libelle: "ROCE", format: "pct" },
  { cle: "detteNetteSurEbitda", libelle: "Dette nette / EBITDA", format: "mult" },
  { cle: "detteCourteSurBrute", libelle: "Part de la dette à moins d'un an", format: "pct" },
  { cle: "couvertureDetteCourte", libelle: "Trésorerie / dette à moins d'un an", format: "mult" },
  { cle: "conversionResultat", libelle: "Flux d'exploitation / résultat net", format: "mult" },
  { cle: "ecartsSurActif", libelle: "Écarts d'acquisition / actif", format: "pct" },
  { cle: "dilution", libelle: "Variation du nombre d'actions", format: "pct" },
  { cle: "caParSalarie", libelle: "CA par salarié (€)", format: "eur" },
];

export type Tendance = "hausse" | "baisse" | "stable" | null;

/** Écart relatif minimal (5 %) entre la première et la dernière valeur connues pour parler de hausse ou de baisse. */
export const SEUIL_TENDANCE = 0.05;

/** Sens d'évolution entre la plus ancienne et la plus récente valeur connue (au moins deux valeurs). */
export function tendance(valeurs: ReadonlyArray<number | null>): Tendance {
  const connues = valeurs.filter((v): v is number => v !== null);
  if (connues.length < 2) return null;
  const debut = connues[0]!;
  const fin = connues[connues.length - 1]!;
  const ecart = fin - debut;
  const repere = Math.max(Math.abs(debut), Math.abs(fin));
  if (repere === 0 || Math.abs(ecart) / repere < SEUIL_TENDANCE) return "stable";
  return ecart > 0 ? "hausse" : "baisse";
}

export type LigneHistorique = {
  readonly cle: keyof Ratios;
  readonly libelle: string;
  readonly format: FormatRatio;
  /** Une valeur par exercice, dans l'ordre de `exercices` (null = donnée absente). */
  readonly valeurs: ReadonlyArray<number | null>;
  readonly tendance: Tendance;
};

/** Les `max` derniers exercices (du plus ancien au plus récent) et leurs ratios. */
export function historique(
  exercices: ReadonlyArray<ChiffresExercice>,
  max = 5,
): { exercices: ReadonlyArray<number>; lignes: ReadonlyArray<LigneHistorique> } {
  const tries = [...exercices].sort((a, b) => a.exercice - b.exercice).slice(-Math.max(1, max));
  const ratios = tries.map((e) => calculerRatios(e, exercices.find((p) => p.exercice === e.exercice - 1)));
  return {
    exercices: tries.map((e) => e.exercice),
    lignes: RATIOS_HISTORIQUE.map((r) => {
      const valeurs = ratios.map((x) => x[r.cle]);
      return { ...r, valeurs, tendance: tendance(valeurs) };
    }),
  };
}

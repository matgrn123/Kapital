import type { ChiffresExercice } from "./types";

// Ratios de comparaison. Les montants restent en centimes ; les ratios sont des nombres
// simples (0,15 = 15 %). Un ratio dont une donnée manque, ou dont le diviseur est nul ou
// négatif, vaut null : on n'invente jamais un chiffre.

export type Ratios = {
  readonly margeOperationnelle: number | null;
  readonly margeEbitda: number | null;
  readonly margeNette: number | null;
  readonly croissanceCa: number | null;
  readonly ebitda: number | null;
  readonly detteNette: number | null;
  readonly detteNetteSurEbitda: number | null;
  readonly roce: number | null;
  readonly fcf: number | null;
};

const diviser = (a: number | undefined | null, b: number | undefined | null): number | null =>
  a === undefined || a === null || b === undefined || b === null || b <= 0 ? null : a / b;

export function ebitda(c: ChiffresExercice): number | null {
  if (c.resultatExploitation === undefined || c.dotationsAmortissements === undefined) return null;
  return c.resultatExploitation + c.dotationsAmortissements;
}

export function detteNette(c: ChiffresExercice): number | null {
  if (c.detteFinanciere === undefined || c.tresorerie === undefined) return null;
  return c.detteFinanciere - c.tresorerie;
}

export function fluxLibre(c: ChiffresExercice): number | null {
  if (c.fluxOperationnel === undefined || c.investissements === undefined) return null;
  return c.fluxOperationnel - c.investissements;
}

export function calculerRatios(c: ChiffresExercice, precedent?: ChiffresExercice): Ratios {
  const e = ebitda(c);
  const dn = detteNette(c);
  const capitauxEmployes =
    c.totalActif !== undefined && c.passifCourant !== undefined ? c.totalActif - c.passifCourant : null;
  const croissance =
    precedent?.chiffreAffaires !== undefined && c.chiffreAffaires !== undefined && precedent.chiffreAffaires > 0
      ? c.chiffreAffaires / precedent.chiffreAffaires - 1
      : null;
  return {
    margeOperationnelle: diviser(c.resultatExploitation, c.chiffreAffaires),
    margeEbitda: diviser(e, c.chiffreAffaires),
    margeNette: diviser(c.resultatNet, c.chiffreAffaires),
    croissanceCa: croissance,
    ebitda: e,
    detteNette: dn,
    detteNetteSurEbitda: diviser(dn, e),
    roce: diviser(c.resultatExploitation, capitauxEmployes),
    fcf: fluxLibre(c),
  };
}

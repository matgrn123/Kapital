import { detteNette, ebitda, fluxLibre } from "./ratios";
import type { ChiffresExercice } from "./types";

// Valorisation. Le cours est saisi à la main (centimes par action). Aucun appel réseau.

export type Multiples = {
  readonly capitalisation: number | null;
  readonly valeurEntreprise: number | null;
  readonly per: number | null;
  readonly veSurEbit: number | null;
  readonly veSurEbitda: number | null;
  readonly rendementFcf: number | null;
  readonly rendementDividende: number | null;
};

const positif = (x: number | null | undefined): x is number => x !== null && x !== undefined && x > 0;

export function multiples(c: ChiffresExercice, coursCentimes: number): Multiples {
  const capi =
    positif(coursCentimes) && positif(c.nombreActions) ? Math.round(coursCentimes * c.nombreActions) : null;
  const dn = detteNette(c);
  // Valeur d'entreprise = capitalisation + dette nette. Les minoritaires et les provisions
  // de retraite ne sont pas pris en compte (à ajuster à la main si besoin).
  const ve = capi !== null && dn !== null ? capi + dn : null;
  const resultat = c.resultatNetPartGroupe ?? c.resultatNet;
  const fcf = fluxLibre(c);
  const e = ebitda(c);
  return {
    capitalisation: capi,
    valeurEntreprise: ve,
    per: capi !== null && positif(resultat) ? capi / resultat : null,
    veSurEbit: ve !== null && positif(c.resultatExploitation) ? ve / c.resultatExploitation : null,
    veSurEbitda: ve !== null && positif(e) ? ve / e : null,
    rendementFcf: capi !== null && fcf !== null ? fcf / capi : null,
    rendementDividende: capi !== null && c.dividendesVerses !== undefined ? c.dividendesVerses / capi : null,
  };
}

export type HypothesesDcf = {
  /** Flux de trésorerie libre de départ (centimes), année 0. */
  readonly fluxBase: number;
  /** Croissance annuelle du flux pendant la période explicite (0,05 = 5 %). */
  readonly croissance: number;
  readonly tauxActualisation: number;
  readonly croissanceTerminale: number;
  readonly annees: number;
  readonly detteNette: number;
  readonly nombreActions: number;
};

export type ResultatDcf = { readonly valeurEntreprise: number; readonly valeurCapitaux: number; readonly valeurParAction: number };
export type FourchetteDcf = { readonly bas: ResultatDcf; readonly central: ResultatDcf; readonly haut: ResultatDcf };

export function dcf(h: HypothesesDcf): ResultatDcf | null {
  if (!(h.fluxBase > 0) || !(h.nombreActions > 0) || !Number.isInteger(h.annees) || h.annees < 1) return null;
  if (!(h.tauxActualisation > h.croissanceTerminale)) return null;
  let somme = 0;
  let flux = h.fluxBase;
  for (let t = 1; t <= h.annees; t++) {
    flux *= 1 + h.croissance;
    somme += flux / (1 + h.tauxActualisation) ** t;
  }
  const valeurTerminale = (flux * (1 + h.croissanceTerminale)) / (h.tauxActualisation - h.croissanceTerminale);
  const ve = Math.round(somme + valeurTerminale / (1 + h.tauxActualisation) ** h.annees);
  const capitaux = ve - h.detteNette;
  return { valeurEntreprise: ve, valeurCapitaux: capitaux, valeurParAction: Math.round(capitaux / h.nombreActions) };
}

/** Fourchette : central, puis bas (croissance moins l'écart, taux plus l'écart) et haut (l'inverse). */
export function dcfFourchette(h: HypothesesDcf, ecart: { croissance: number; taux: number }): FourchetteDcf | null {
  const central = dcf(h);
  const bas = dcf({ ...h, croissance: h.croissance - ecart.croissance, tauxActualisation: h.tauxActualisation + ecart.taux });
  const haut = dcf({ ...h, croissance: h.croissance + ecart.croissance, tauxActualisation: h.tauxActualisation - ecart.taux });
  if (!central || !bas || !haut) return null;
  return { bas, central, haut };
}

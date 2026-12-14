import { PARAMETRES_ANALYSE as P } from "./parametres";

// Budget de l'IA. Tout en centimes de dollar (entiers). Fonctions pures : la date est fournie.

export type UsageTokens = { readonly entree: number; readonly sortie: number; readonly cacheLecture: number };

/** Coût d'un appel, arrondi au centime supérieur (on ne sous-estime jamais la dépense). */
export function coutCentimes(u: UsageTokens): number {
  const brut =
    (u.entree * P.prixEntreeParMillion.valeur +
      u.sortie * P.prixSortieParMillion.valeur +
      u.cacheLecture * P.prixCacheLectureParMillion.valeur) /
    1_000_000;
  return brut <= 0 ? 0 : Math.ceil(brut - 1e-9);
}

export function estimerCoutAnalyse(pagesDuDocument: number): { pagesEnvoyees: number; coutCentimes: number } {
  const pagesEnvoyees = Math.min(Math.max(0, Math.floor(pagesDuDocument)), P.pagesMaxEnvoyees.valeur);
  return {
    pagesEnvoyees,
    coutCentimes: coutCentimes({
      entree: pagesEnvoyees * P.tokensParPageEstimes.valeur,
      sortie: P.tokensSortieMax.valeur,
      cacheLecture: 0,
    }),
  };
}

export function decisionBudget(a: { depenseMois: number; plafond: number; estimation: number }): { autorise: boolean; raison?: string } {
  if (a.depenseMois + a.estimation > a.plafond) {
    return {
      autorise: false,
      raison: `Plafond mensuel atteint : ${(a.depenseMois / 100).toFixed(2)} $ déjà dépensés, cette analyse en coûterait environ ${(a.estimation / 100).toFixed(2)} $ pour un plafond de ${(a.plafond / 100).toFixed(2)} $. Relevez le plafond dans les réglages si vous le souhaitez.`,
    };
  }
  return { autorise: true };
}

export function moisDe(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

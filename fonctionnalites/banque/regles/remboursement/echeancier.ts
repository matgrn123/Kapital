import type { Pret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, moisJeu, type Centimes, type MoisJeu } from "../../../../noyau/regles/types/primitifs.js";
import { mensualite, type EcheancePret } from "../calculs.js";
import { echeancierPret } from "../offres/echeancier.js";
import type { ModeRemboursement } from "../types.js";

// Chantier B : l'échéancier « en cours » d'un prêt. Il naît à la signature et chaque opération
// (remboursement anticipé, report, impayé) le recalcule à partir du capital restant dû.

/** Point de départ de l'échéancier en cours (voir Pret.echeancierEnCours). */
export type BaseEcheancier = {
  readonly capital: Centimes;
  /** L'échéance j (1 à dureeMois) tombe à la clôture du mois moisDebut + j. */
  readonly moisDebut: MoisJeu;
  readonly dureeMois: number;
  /** Numéro (loan_schedules.numero) de l'échéance j = 1. */
  readonly premierNumero: number;
};

/** Une échéance avec son numéro dans loan_schedules et le mois de jeu de sa clôture. */
export type LigneEcheancier = EcheancePret & { readonly mois: MoisJeu };

/**
 * Lignes d'échéancier à enregistrer pour un prêt (loan_schedules) : les lignes à venir à partir
 * de `depuisNumero` sont remplacées par `lignes`. `numeroMarque` (s'il existe) prend le statut
 * `statutMarque` : l'échéance reportée ou impayée garde sa trace.
 */
export type ModificationEcheancier = {
  readonly pretId: string;
  readonly depuisNumero: number;
  readonly numeroMarque: number | null;
  readonly statutMarque: "reportee" | "impayee" | null;
  readonly lignes: readonly LigneEcheancier[];
};

export function baseEcheancier(p: Pret): BaseEcheancier {
  return (
    p.echeancierEnCours ?? {
      capital: p.capitalInitial,
      moisDebut: p.moisDebut,
      dureeMois: p.dureeTotaleMois,
      premierNumero: 1,
    }
  );
}

/** Toutes les lignes de l'échéancier en cours (numéros et mois de jeu inclus). */
export function lignesDepuisBase(
  base: BaseEcheancier,
  tauxAnnuel: number,
  mode: ModeRemboursement = "amortissable",
): readonly LigneEcheancier[] {
  if (base.capital <= 0 || base.dureeMois <= 0) return [];
  // Amortissable ou in fine (chantier C) : intérêts seuls chaque mois, capital à la fin.
  return echeancierPret(base.capital, tauxAnnuel, base.dureeMois, mode).map((e, i) => ({
    ...e,
    numero: base.premierNumero + i,
    mois: moisJeu(base.moisDebut + i + 1),
  }));
}

export function lignesEcheancier(p: Pret): readonly LigneEcheancier[] {
  return lignesDepuisBase(baseEcheancier(p), p.tauxAnnuel, p.mode);
}

/** Mensualité de l'échéancier en cours (hors dernière échéance d'ajustement). */
export function mensualiteEnCours(p: Pret): Centimes {
  const b = baseEcheancier(p);
  if (b.capital <= 0 || b.dureeMois <= 0) return centimes(0);
  if (p.mode === "in_fine") return interetsDuMois(b.capital, p.tauxAnnuel);
  return mensualite(b.capital, p.tauxAnnuel, b.dureeMois);
}

export function pretActif(p: Pret): boolean {
  return p.capitalRestant > 0 && p.dechuAuMois === undefined;
}

/**
 * Échéances pas encore payées au mois `mois` (avant sa clôture) : à partir du mois en cours,
 * et dont le capital restant après paiement est sous le capital restant dû actuel (une échéance
 * déjà payée ne revient jamais).
 */
export function echeancesRestantes(p: Pret, mois: number): readonly LigneEcheancier[] {
  if (!pretActif(p)) return [];
  const lignes = lignesEcheancier(p);
  // In fine : le capital ne baisse qu'à la dernière échéance, seul le mois fait foi.
  const i =
    p.mode === "in_fine"
      ? lignes.findIndex((l) => l.mois >= mois)
      : lignes.findIndex((l) => l.mois >= mois && l.capitalRestantApres < p.capitalRestant);
  return i < 0 ? [] : lignes.slice(i);
}

export function prochaineEcheance(p: Pret, mois: number): LigneEcheancier | null {
  return echeancesRestantes(p, mois)[0] ?? null;
}

/** Échéance due à la clôture de `mois`, si elle n'est pas déjà payée. */
export function echeanceDuMois(p: Pret, mois: number): LigneEcheancier | null {
  const e = prochaineEcheance(p, mois);
  return e && e.mois === mois ? e : null;
}

export function sommeLignes(lignes: readonly LigneEcheancier[], champ: "montant" | "interets"): number {
  return lignes.reduce((s, l) => s + l[champ], 0);
}

/** Intérêts d'un mois sur un capital, arrondis au centime (même calcul que genererEcheancier). */
export function interetsDuMois(capital: number, tauxAnnuel: number): Centimes {
  return centimes(Math.round(capital * (tauxAnnuel / 12)));
}

/**
 * Durée pour rembourser `capital` en gardant (au plus) la mensualité `mensualiteVoulue` :
 * le nombre entier de mois juste suffisant, borné à [1, dureeMax].
 */
export function dureePourMensualite(
  capital: number,
  tauxAnnuel: number,
  mensualiteVoulue: number,
  dureeMax: number,
): number {
  if (capital <= 0) return 0;
  if (mensualiteVoulue <= 0) return dureeMax;
  const i = tauxAnnuel / 12;
  let n: number;
  if (i === 0) {
    n = Math.ceil(capital / mensualiteVoulue);
  } else {
    const x = 1 - (capital * i) / mensualiteVoulue;
    n = x <= 0 ? dureeMax : Math.ceil(-Math.log(x) / Math.log(1 + i) - 1e-9);
  }
  // L'arrondi au centime peut donner une mensualité d'un centime au-dessus : on allonge d'un mois.
  while (n < dureeMax && mensualite(centimes(capital), tauxAnnuel, n) > mensualiteVoulue) n += 1;
  return Math.min(Math.max(n, 1), dureeMax);
}

import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier, type EcheancePret } from "../calculs.js";
import type { ModeRemboursement } from "../types.js";

// Chantier C : échéancier in fine, échéancier selon le mode, coût total et TEG.

/**
 * In fine : chaque mois, seulement les intérêts du capital entier ; à la dernière échéance,
 * les intérêts plus tout le capital.
 */
export function genererEcheancierInFine(capital: Centimes, tauxAnnuel: number, dureeMois: number): readonly EcheancePret[] {
  if (capital <= 0) throw new Error("capital doit être > 0");
  if (dureeMois <= 0 || !Number.isInteger(dureeMois)) throw new Error("dureeMois doit être un entier > 0");
  if (tauxAnnuel < 0) throw new Error("tauxAnnuel doit être >= 0");
  const interets = centimes(Math.round((capital * tauxAnnuel) / 12));
  const lignes: EcheancePret[] = [];
  for (let k = 1; k < dureeMois; k++) {
    lignes.push({ numero: k, montant: interets, interets, amortissement: centimes(0), capitalRestantApres: capital });
  }
  lignes.push({
    numero: dureeMois,
    montant: centimes(capital + interets),
    interets,
    amortissement: capital,
    capitalRestantApres: centimes(0),
  });
  return lignes;
}

/** L'échéancier d'un prêt selon son mode (amortissable par défaut, comme les prêts d'avant le chantier C). */
export function echeancierPret(
  capital: Centimes,
  tauxAnnuel: number,
  dureeMois: number,
  mode: ModeRemboursement = "amortissable",
): readonly EcheancePret[] {
  return mode === "in_fine"
    ? genererEcheancierInFine(capital, tauxAnnuel, dureeMois)
    : genererEcheancier(capital, tauxAnnuel, dureeMois);
}

export function interetsTotaux(echeancier: readonly EcheancePret[]): Centimes {
  return centimes(echeancier.reduce((s, e) => s + e.interets, 0));
}

/**
 * Taux effectif global (ratio annuel) : le taux mensuel i qui égalise l'argent réellement reçu
 * (montant − frais payés à la signature) et la valeur actuelle des échéances, multiplié par 12
 * (taux proportionnel, comme pour un crédit professionnel). Recherche par dichotomie, déterministe.
 */
export function calculerTeg(montantRecu: number, echeancier: readonly EcheancePret[]): number {
  const total = echeancier.reduce((s, e) => s + e.montant, 0);
  if (!(montantRecu > 0) || echeancier.length === 0) return 0;
  if (total <= montantRecu) return 0;
  const valeurActuelle = (i: number) =>
    echeancier.reduce((s, e) => s + e.montant / Math.pow(1 + i, e.numero), 0);
  let bas = 0;
  let haut = 1; // 100 % par mois : largement au-dessus de toute offre réaliste
  for (let n = 0; n < 100; n++) {
    const milieu = (bas + haut) / 2;
    if (valeurActuelle(milieu) > montantRecu) bas = milieu;
    else haut = milieu;
  }
  return Math.round(((bas + haut) / 2) * 12 * 1e6) / 1e6;
}

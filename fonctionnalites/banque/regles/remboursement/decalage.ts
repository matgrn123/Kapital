import type { Pret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import {
  echeancesRestantes,
  interetsDuMois,
  lignesDepuisBase,
  type BaseEcheancier,
  type LigneEcheancier,
} from "./echeancier.js";

// Chantier B : décaler d'un mois l'échéance `ligne` (report accordé ou impayé). Rien n'est
// prélevé ; les intérêts du mois sont ajoutés au capital (intérêts capitalisés) ; l'échéancier
// repart le mois suivant avec le même nombre d'échéances, la fin du prêt recule d'un mois.

export type Decalage = {
  readonly interetsCapitalises: Centimes;
  readonly capitalApres: Centimes;
  readonly base: BaseEcheancier;
  readonly lignesAvant: readonly LigneEcheancier[];
  readonly lignesApres: readonly LigneEcheancier[];
};

export function decalerEcheance(p: Pret, ligne: LigneEcheancier): Decalage {
  const lignesAvant = echeancesRestantes(p, ligne.mois);
  const interets = interetsDuMois(p.capitalRestant, p.tauxAnnuel);
  const capitalApres = centimes(p.capitalRestant + interets);
  const base: BaseEcheancier = {
    capital: capitalApres,
    moisDebut: ligne.mois,
    dureeMois: Math.max(lignesAvant.length, 1),
    premierNumero: ligne.numero + 1,
  };
  return {
    interetsCapitalises: interets,
    capitalApres,
    base,
    lignesAvant,
    lignesApres: lignesDepuisBase(base, p.tauxAnnuel, p.mode),
  };
}

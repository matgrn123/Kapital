import type { Parametres } from "@kapital/content";

// Chantier A (« Ma dette ») : seuils lus dans les paramètres dette_* (parametres-v1.json).

export class ErreurDette extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurDette";
  }
}

/** Deux seuils croissants : au-dessus du premier, « à surveiller » ; au-dessus du second, « dangereux ». */
export type SeuilsRatioDette = {
  readonly surveiller: number;
  readonly danger: number;
};

export type ReglesDette = {
  /** Dette financière / fonds propres (ratio). */
  readonly detteSurFondsPropres: SeuilsRatioDette;
  /** Dette / résultat d'exploitation annuel (années). */
  readonly anneesRemboursement: SeuilsRatioDette;
  /** Échéances des 12 prochains mois / chiffre d'affaires annuel (ratio). */
  readonly partCaRemboursements: SeuilsRatioDette;
  /** Durée d'activité minimale avant d'annualiser chiffre d'affaires et résultat (mois). */
  readonly historiqueMinMois: number;
};

function lire(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new ErreurDette(`Paramètre manquant : ${cle}.`);
  if (!Number.isFinite(p.valeur)) throw new ErreurDette(`Paramètre ${cle} : valeur invalide (${p.valeur}).`);
  return p.valeur;
}

function seuils(params: Parametres, prefixe: string): SeuilsRatioDette {
  const surveiller = lire(params, `${prefixe}_seuil_surveiller`);
  const danger = lire(params, `${prefixe}_seuil_danger`);
  if (surveiller <= 0) throw new ErreurDette(`${prefixe}_seuil_surveiller doit être strictement positif, reçu ${surveiller}.`);
  if (danger <= surveiller) {
    throw new ErreurDette(`${prefixe} : le seuil dangereux (${danger}) doit dépasser le seuil à surveiller (${surveiller}).`);
  }
  return { surveiller, danger };
}

export function reglesDetteDepuis(params: Parametres): ReglesDette {
  const historiqueMinMois = lire(params, "dette_historique_min_mois");
  if (historiqueMinMois <= 0) {
    throw new ErreurDette(`dette_historique_min_mois doit être strictement positif, reçu ${historiqueMinMois}.`);
  }
  return {
    detteSurFondsPropres: seuils(params, "dette_ratio_fonds_propres"),
    anneesRemboursement: seuils(params, "dette_annees_remboursement"),
    partCaRemboursements: seuils(params, "dette_part_ca_remboursements"),
    historiqueMinMois,
  };
}

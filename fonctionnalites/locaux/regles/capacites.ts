import type { TypeBatiment } from "@kapital/content";

// Ce que permettent les locaux de la société, tous ensemble : plafond de postes, place de stockage,
// places de bureau, bonus de cadence de l'usine. C'est ce que lisent Production, Stock-ventes et
// Salariés. Fonction pure.

export type CapacitesLocaux = {
  readonly nombreLocaux: number;
  /** Plafond de postes de production, tous locaux. */
  readonly postesMax: number;
  /** Pièces finies stockables, tous locaux. */
  readonly stockPieces: number;
  /** Postes d'encadrement accueillis, tous locaux. */
  readonly placesBureau: number;
  /** Bonus de cadence (ratio) : moyenne des bonus des locaux pondérée par leurs postes. */
  readonly bonusCadence: number;
  readonly aUneUsine: boolean;
};

/** Un local de la société : seul compte son identifiant dans le catalogue des bâtiments. */
export type LocalDeLaSociete = { readonly batimentId?: string | null };

/**
 * Un local sans bâtiment du catalogue (ancienne ligne, identifiant inconnu) est compté dans
 * `nombreLocaux` mais n'apporte aucune capacité.
 */
export function capacitesDesLocaux(
  locaux: readonly LocalDeLaSociete[],
  catalogue: readonly TypeBatiment[],
): CapacitesLocaux {
  let postesMax = 0;
  let stockPieces = 0;
  let placesBureau = 0;
  let cadencePonderee = 0;
  let aUneUsine = false;
  for (const local of locaux) {
    const b = catalogue.find((x) => x.id === local.batimentId);
    if (!b) continue;
    postesMax += b.postes_max;
    stockPieces += b.capacite_stock_pieces;
    placesBureau += b.places_bureau;
    cadencePonderee += b.bonus_cadence_ratio * b.postes_max;
    if (b.categorie === "usine") aUneUsine = true;
  }
  return {
    nombreLocaux: locaux.length,
    postesMax,
    stockPieces,
    placesBureau,
    bonusCadence: postesMax > 0 ? cadencePonderee / postesMax : 0,
    aUneUsine,
  };
}

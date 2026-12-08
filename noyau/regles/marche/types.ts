import type { AxeImage, Gamme } from "../types/entreprise.js";
import type { Centimes, IdEntreprise } from "../types/primitifs.js";

export type CoefficientsAttraction = {
  readonly qualite: number;
  readonly notoriete: number;
  readonly desirabilite: number;
  readonly presenceRevendeur: number;
  readonly prix: number;
  /**
   * Ticket « Effet sur les ventes » : une marque désirée fait accepter un prix plus élevé. Le
   * coefficient de prix est multiplié par 1 − s × (désirabilité − 50) / 100 (borné à 0,2).
   * Absent : 0 (pas d'effet).
   */
  readonly sensibilitePrixDesirabilite?: number;
};

export type OffreEntreprise = {
  readonly entreprise: IdEntreprise;
  readonly qualite: number;
  readonly notoriete: number;
  readonly desirabilite: number;
  readonly presenceRevendeur: number;
  readonly prix: Centimes;
  /** Attrait en plus dû à l'image de la marque, déjà pondéré par le segment (0 sans image). */
  readonly bonusImage?: number;
  /** Attrait en plus dû au nombre de produits proposés sur ce canal (0 pour un seul produit). */
  readonly bonusChoix?: number;
  /** Ticket « Disponibilité » : attrait perdu après une rupture de stock le mois dernier. */
  readonly malusRupture?: number;
};

/** Ce que les clients d'une gamme recherchent dans l'image d'une marque (poids par axe, de −1 à 1). */
export type PreferencesImage = Readonly<Record<AxeImage, number>>;

/** Règles du marché ajoutées par les tickets « Image perçue » et « Attractivité de l'offre ». */
export type ReglesImageMarche = {
  /** Poids de l'image dans l'attrait, par gamme. */
  readonly coefficientImage: Readonly<Record<Gamme, number>>;
  readonly preferences: Readonly<Record<Gamme, PreferencesImage>>;
  /** Poids du choix : attrait en plus = coefficient × ln(nombre de produits sur le canal). */
  readonly coefficientChoix: number;
};

/** Attrait d'une offre, morceau par morceau (pour l'expliquer au joueur). */
export type DetailAttrait = {
  readonly qualite: number;
  readonly marque: number;
  readonly distribution: number;
  readonly prix: number;
  readonly image: number;
  readonly choix: number;
  /** Ticket « Disponibilité » : attrait perdu après une rupture le mois dernier (0 ou négatif). */
  readonly disponibilite: number;
  readonly total: number;
};

export type OffreFrange = {
  readonly qualite: number;
  readonly notoriete: number;
  readonly desirabilite: number;
  readonly presenceRevendeur: number;
  readonly prix: Centimes;
};

export type SegmentAttraction = {
  readonly gamme: Gamme;
  readonly prixReference: Centimes;
  readonly coefficients: CoefficientsAttraction;
  readonly frange: OffreFrange;
  readonly poidsFrange: number;
};

export type PartsSegment = {
  readonly parts: Readonly<Record<string, number>>;
  readonly partFrange: number;
};

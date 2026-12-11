import type {
  Centimes,
  IdMatiere,
  IdProduit,
  Minutes,
} from "./primitifs.js";

/**
 * Gamme V1 (décision de Mathieu du 11 décembre 2026) : t-shirt, sweat à capuche, maillot de bain.
 * Chemise et sac en toile restent dans le type pour l'historique des parties (produits inactifs).
 */
export type TypeProduit = "t_shirt" | "sweat_capuche" | "maillot_bain" | "chemise" | "sac_toile";

export type TypeMatiere =
  | "jersey_coton"
  | "popeline"
  | "toile_coton"
  | "molleton"
  | "tissu_maillot"
  | "fournitures";

export type UniteMatiere = "metre" | "lot";

export type Matiere = {
  readonly id: IdMatiere;
  readonly type: TypeMatiere;
  readonly nom: string;
  readonly unite: UniteMatiere;
};

export type Produit = {
  readonly id: IdProduit;
  readonly type: TypeProduit;
  readonly nom: string;
  readonly matiere: IdMatiere;
  readonly consommationParPiece: number;
  readonly fournituresParPiece: Centimes;
  readonly tempsStandard: Minutes;
};

// Comparateur « produire N pièces ici ou là » (ticket « Choisir son mode de production »,
// validé par Mathieu le 10 décembre 2026). Calcul d'affichage seulement : le serveur
// recalcule tout à la commande. Montants en centimes.

export type TypeSource = "atelier" | "faconnier" | "grossiste";

export type OptionProduction = {
  readonly id: string;
  readonly nom: string;
  readonly type: TypeSource;
  /** Pays du façonnier ; absent pour l'atelier. */
  readonly pays?: string;
  /**
   * Coût variable d'une pièce : façon + matière pour un façonnier, prix tout compris pour le
   * grossiste, matière et fournitures seulement pour l'atelier (salaires et loyer sont fixes).
   * Null si inconnu.
   */
  readonly coutParPiece: number | null;
  readonly minimum: number;
  /** Délai en heures réelles ; null pour l'atelier, qui produit au fil du mois. */
  readonly delaiHeures: number | null;
  /** Fiabilité de 0 à 1 ; null si sans objet. */
  readonly fiabilite: number | null;
  /** Faux si la source ne peut pas servir (pas d'atelier, produit non fabriqué…). */
  readonly disponible: boolean;
  /** Pourquoi la source ne peut pas servir, quand disponible est faux. */
  readonly raison?: string;
};

export type LigneComparaison = OptionProduction & {
  readonly total: number | null;
  /** La source peut servir pour cette quantité. */
  readonly possible: boolean;
  /** Ce qui empêche de commander cette quantité ici. */
  readonly obstacle: string | null;
  readonly moinsChere: boolean;
  readonly plusRapide: boolean;
};

/** Compare les sources pour une quantité : coût total, obstacle, la moins chère et la plus rapide. */
export function comparerOptions(options: readonly OptionProduction[], quantite: number): LigneComparaison[] {
  const q = Math.max(0, Math.floor(quantite));
  const lignes = options.map((o) => {
    let obstacle: string | null = null;
    if (!o.disponible) obstacle = o.raison ?? "Indisponible.";
    else if (o.coutParPiece === null) obstacle = "Ne fait pas ce produit.";
    else if (q < o.minimum) obstacle = `Minimum ${o.minimum.toLocaleString("fr-FR")} pièces.`;
    return {
      ...o,
      total: o.coutParPiece === null ? null : o.coutParPiece * q,
      possible: obstacle === null,
      obstacle,
      moinsChere: false,
      plusRapide: false,
    };
  });
  const possibles = lignes.filter((l) => l.possible);
  if (possibles.length > 1) {
    const coutMin = Math.min(...possibles.map((l) => l.coutParPiece as number));
    const avecDelai = possibles.filter((l) => l.delaiHeures !== null);
    const delaiMin = avecDelai.length > 0 ? Math.min(...avecDelai.map((l) => l.delaiHeures as number)) : null;
    for (const l of lignes) {
      if (!l.possible) continue;
      l.moinsChere = l.coutParPiece === coutMin;
      l.plusRapide = delaiMin !== null && l.delaiHeures === delaiMin;
    }
  }
  return lignes;
}

/** Coût de la matière et des fournitures d'une pièce, chutes comprises (centimes, arrondi). */
export function coutMatiereParPiece(e: {
  prixMatiereParUnite: number;
  consommationParPiece: number;
  tauxChute: number;
  fournituresParPiece: number;
}): number {
  return Math.round(e.prixMatiereParUnite * e.consommationParPiece * (1 + e.tauxChute)) + e.fournituresParPiece;
}

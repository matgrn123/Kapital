// Types de l'analyse financière. Tous les montants sont en centimes (entiers).

export type SourceChiffres = "esef" | "manuel";

/** Chiffres clés d'un exercice. Un champ absent est « inconnu », jamais zéro. */
export type ChiffresExercice = {
  readonly exercice: number;
  readonly source: SourceChiffres;
  readonly chiffreAffaires?: number;
  readonly resultatExploitation?: number;
  readonly dotationsAmortissements?: number;
  readonly resultatNet?: number;
  readonly resultatNetPartGroupe?: number;
  readonly totalActif?: number;
  readonly passifCourant?: number;
  readonly capitauxPropres?: number;
  readonly detteFinanciere?: number;
  readonly tresorerie?: number;
  readonly fluxOperationnel?: number;
  /** Investissements corporels et incorporels, en valeur positive. */
  readonly investissements?: number;
  readonly dividendesVerses?: number;
  /** Nombre d'actions (un compte, pas des centimes). */
  readonly nombreActions?: number;
};

export type CleChiffre = Exclude<keyof ChiffresExercice, "exercice" | "source">;

export const CLES_CHIFFRES: ReadonlyArray<CleChiffre> = [
  "chiffreAffaires", "resultatExploitation", "dotationsAmortissements", "resultatNet",
  "resultatNetPartGroupe", "totalActif", "passifCourant", "capitauxPropres", "detteFinanciere",
  "tresorerie", "fluxOperationnel", "investissements", "dividendesVerses", "nombreActions",
];

export const LIBELLES_CHIFFRES: Record<CleChiffre, string> = {
  chiffreAffaires: "Chiffre d'affaires",
  resultatExploitation: "Résultat d'exploitation (EBIT)",
  dotationsAmortissements: "Dotations aux amortissements",
  resultatNet: "Résultat net",
  resultatNetPartGroupe: "Résultat net part du groupe",
  totalActif: "Total de l'actif",
  passifCourant: "Passif courant",
  capitauxPropres: "Capitaux propres",
  detteFinanciere: "Dette financière brute",
  tresorerie: "Trésorerie et équivalents",
  fluxOperationnel: "Flux de trésorerie d'exploitation",
  investissements: "Investissements (capex)",
  dividendesVerses: "Dividendes versés",
  nombreActions: "Nombre d'actions",
};

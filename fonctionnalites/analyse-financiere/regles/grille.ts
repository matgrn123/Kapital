// Grille d'investissement : critères et seuils réglés par l'utilisateur. Pour chaque critère,
// « passe », « coince » ou « inconnu » (donnée absente), avec la source du chiffre. Elle
// liste des arguments pour et contre ; elle ne rend JAMAIS de verdict d'achat ou de vente.

export const IDS_INDICATEURS = [
  "margeOperationnelle", "margeEbitda", "margeNette", "croissanceCa",
  "detteNetteSurEbitda", "roce", "per", "veSurEbit", "rendementFcf", "rendementDividende",
  "conversionResultat", "ecartsSurActif", "detteCourteSurBrute", "couvertureDetteCourte", "dilution",
  "partPremierClient", "perRelatifSecteur", "veEbitRelatifSecteur",
] as const;
export type IndicateurId = (typeof IDS_INDICATEURS)[number];

export const LIBELLES_INDICATEURS: Record<IndicateurId, string> = {
  margeOperationnelle: "Marge opérationnelle",
  margeEbitda: "Marge d'EBITDA",
  margeNette: "Marge nette",
  croissanceCa: "Croissance du chiffre d'affaires",
  detteNetteSurEbitda: "Dette nette / EBITDA",
  roce: "ROCE",
  per: "PER",
  veSurEbit: "VE / EBIT",
  rendementFcf: "Rendement du FCF",
  rendementDividende: "Rendement du dividende",
  conversionResultat: "Flux d'exploitation / résultat net",
  ecartsSurActif: "Écarts d'acquisition / actif",
  detteCourteSurBrute: "Part de la dette à moins d'un an",
  couvertureDetteCourte: "Trésorerie / dette à moins d'un an",
  dilution: "Variation du nombre d'actions",
  partPremierClient: "Part du premier client dans le CA",
  perRelatifSecteur: "PER relatif à la médiane des concurrents",
  veEbitRelatifSecteur: "VE / EBIT relatif à la médiane des concurrents",
};

/** Les ratios exprimés en multiple (x) ; les autres sont des pourcentages. */
export const INDICATEURS_EN_MULTIPLE: ReadonlySet<IndicateurId> = new Set(["detteNetteSurEbitda", "per", "veSurEbit", "couvertureDetteCourte"]);

export type Critere = {
  readonly id: string;
  readonly indicateur: IndicateurId;
  /** « min » : la valeur doit être au moins le seuil ; « max » : au plus le seuil. */
  readonly sens: "min" | "max";
  readonly seuil: number;
};

export type Indicateurs = Partial<Record<IndicateurId, { readonly valeur: number | null; readonly source: string }>>;

export type StatutCritere = "passe" | "coince" | "inconnu";

export type LigneGrille = {
  readonly critere: Critere;
  readonly statut: StatutCritere;
  readonly valeur: number | null;
  readonly source: string;
  readonly phrase: string;
};

export type ResultatGrille = {
  readonly lignes: ReadonlyArray<LigneGrille>;
  readonly pour: ReadonlyArray<string>;
  readonly contre: ReadonlyArray<string>;
  readonly inconnus: ReadonlyArray<string>;
};

function formater(id: IndicateurId, x: number): string {
  return INDICATEURS_EN_MULTIPLE.has(id)
    ? `${x.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}x`
    : `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

export function evaluerGrille(criteres: ReadonlyArray<Critere>, indicateurs: Indicateurs): ResultatGrille {
  const lignes = criteres.map((critere): LigneGrille => {
    const lib = LIBELLES_INDICATEURS[critere.indicateur];
    const mesure = indicateurs[critere.indicateur];
    const valeur = mesure?.valeur ?? null;
    const source = mesure?.source ?? "donnée absente";
    const seuilTxt = `${critere.sens === "min" ? "≥" : "≤"} ${formater(critere.indicateur, critere.seuil)}`;
    if (valeur === null) {
      return { critere, statut: "inconnu", valeur, source, phrase: `${lib} : donnée absente (seuil ${seuilTxt}).` };
    }
    const ok = critere.sens === "min" ? valeur >= critere.seuil : valeur <= critere.seuil;
    return {
      critere,
      statut: ok ? "passe" : "coince",
      valeur,
      source,
      phrase: `${lib} : ${formater(critere.indicateur, valeur)}, seuil ${seuilTxt} (${source}).`,
    };
  });
  return {
    lignes,
    pour: lignes.filter((l) => l.statut === "passe").map((l) => l.phrase),
    contre: lignes.filter((l) => l.statut === "coince").map((l) => l.phrase),
    inconnus: lignes.filter((l) => l.statut === "inconnu").map((l) => l.phrase),
  };
}

import { describe, expect, it } from "vitest";
import { comparerOptions, coutMatiereParPiece, type OptionProduction } from "./comparateur";

const portugal: OptionProduction = {
  id: "fac_pt",
  nom: "Confecção Porto",
  type: "faconnier",
  pays: "Portugal",
  coutParPiece: 700,
  minimum: 75,
  delaiHeures: 6,
  fiabilite: 0.9,
  disponible: true,
};
const turquie: OptionProduction = { ...portugal, id: "fac_tr", nom: "Istanbul Garment", pays: "Turquie", coutParPiece: 550, minimum: 300, delaiHeures: 8 };
const grossiste: OptionProduction = { ...portugal, id: "gros_local", nom: "Grossiste", type: "grossiste", coutParPiece: 1100, minimum: 1, delaiHeures: 0.5, fiabilite: null };
const atelier: OptionProduction = {
  id: "atelier",
  nom: "Ton atelier",
  type: "atelier",
  coutParPiece: null,
  minimum: 1,
  delaiHeures: null,
  fiabilite: null,
  disponible: false,
  raison: "Il te faut un atelier.",
};

describe("comparerOptions", () => {
  it("calcule le total et repère la moins chère et la plus rapide parmi les sources possibles", () => {
    const l = comparerOptions([portugal, turquie, grossiste, atelier], 300);
    const parId = new Map(l.map((x) => [x.id, x]));
    expect(parId.get("fac_pt")!.total).toBe(210_000);
    expect(parId.get("fac_tr")!.moinsChere).toBe(true);
    expect(parId.get("fac_pt")!.moinsChere).toBe(false);
    expect(parId.get("gros_local")!.plusRapide).toBe(true);
    expect(parId.get("atelier")!.possible).toBe(false);
    expect(parId.get("atelier")!.obstacle).toBe("Il te faut un atelier.");
  });

  it("sous le minimum, la source n'est pas possible et ne peut pas être « la moins chère »", () => {
    const l = comparerOptions([portugal, turquie], 100);
    const tr = l.find((x) => x.id === "fac_tr")!;
    expect(tr.possible).toBe(false);
    expect(tr.obstacle).toBe("Minimum 300 pièces.");
    expect(tr.moinsChere).toBe(false);
    // Une seule source possible : aucune étiquette (rien à comparer).
    expect(l.find((x) => x.id === "fac_pt")!.moinsChere).toBe(false);
  });

  it("un façonnier qui ne fait pas le produit est écarté", () => {
    const l = comparerOptions([{ ...portugal, coutParPiece: null }], 100);
    expect(l[0]!.possible).toBe(false);
    expect(l[0]!.total).toBeNull();
  });
});

describe("coutMatiereParPiece", () => {
  it("matière chutes comprises, plus les fournitures", () => {
    // 420 c le mètre × 1,2 m × 1,15 = 579,6 → 580 ; + 60 de fournitures.
    expect(coutMatiereParPiece({ prixMatiereParUnite: 420, consommationParPiece: 1.2, tauxChute: 0.15, fournituresParPiece: 60 })).toBe(640);
  });
});

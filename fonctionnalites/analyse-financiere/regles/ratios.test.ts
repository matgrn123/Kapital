import { describe, expect, it } from "vitest";
import { calculerRatios } from "./ratios";
import type { ChiffresExercice } from "./types";

const n: ChiffresExercice = {
  exercice: 2024, source: "esef",
  chiffreAffaires: 1_000_000_00, resultatExploitation: 150_000_00, dotationsAmortissements: 50_000_00,
  resultatNet: 100_000_00, totalActif: 2_000_000_00, passifCourant: 500_000_00,
  detteFinanciere: 600_000_00, tresorerie: 200_000_00, fluxOperationnel: 180_000_00, investissements: 80_000_00,
};
const prec: ChiffresExercice = { exercice: 2023, source: "esef", chiffreAffaires: 800_000_00 };

describe("ratios", () => {
  it("calcule marges, croissance, levier, ROCE et FCF", () => {
    const r = calculerRatios(n, prec);
    expect(r.margeOperationnelle).toBeCloseTo(0.15);
    expect(r.margeEbitda).toBeCloseTo(0.2);
    expect(r.margeNette).toBeCloseTo(0.1);
    expect(r.croissanceCa).toBeCloseTo(0.25);
    expect(r.detteNette).toBe(400_000_00);
    expect(r.detteNetteSurEbitda).toBeCloseTo(2);
    expect(r.roce).toBeCloseTo(0.1); // 150 / (2000 - 500)
    expect(r.fcf).toBe(100_000_00);
  });

  it("renvoie null quand une donnée manque ou qu'un diviseur est nul ou négatif", () => {
    const r = calculerRatios({ exercice: 2024, source: "manuel", chiffreAffaires: 0, resultatExploitation: 10 }, undefined);
    expect(r.margeOperationnelle).toBeNull();
    expect(r.croissanceCa).toBeNull();
    expect(r.detteNetteSurEbitda).toBeNull();
    expect(r.roce).toBeNull();
    expect(r.fcf).toBeNull();
  });

  it("dette nette / EBITDA est null si l'EBITDA est négatif", () => {
    const r = calculerRatios({ exercice: 2024, source: "manuel", resultatExploitation: -10_00, dotationsAmortissements: 5_00, detteFinanciere: 100_00, tresorerie: 0 });
    expect(r.detteNetteSurEbitda).toBeNull();
  });

  it("trésorerie supérieure à la dette : dette nette négative (trésorerie nette)", () => {
    const r = calculerRatios({ exercice: 2024, source: "manuel", detteFinanciere: 10_00, tresorerie: 50_00 });
    expect(r.detteNette).toBe(-40_00);
  });
});

describe("ratios complémentaires", () => {
  const c: ChiffresExercice = {
    exercice: 2024, source: "esef", chiffreAffaires: 1_000_000_00, resultatNet: 100_000_00, fluxOperationnel: 90_000_00,
    totalActif: 2_000_000_00, ecartsAcquisition: 400_000_00, detteFinanciere: 600_000_00, detteCourte: 150_000_00,
    tresorerie: 300_000_00, effectifs: 5_000, nombreActions: 1_020_000,
  };
  const prec: ChiffresExercice = { exercice: 2023, source: "esef", nombreActions: 1_000_000 };
  it("calcule qualité des bénéfices, goodwill, dette courte, couverture, CA par salarié et dilution", () => {
    const r = calculerRatios(c, prec);
    expect(r.conversionResultat).toBeCloseTo(0.9);
    expect(r.ecartsSurActif).toBeCloseTo(0.2);
    expect(r.detteCourteSurBrute).toBeCloseTo(0.25);
    expect(r.couvertureDetteCourte).toBeCloseTo(2);
    expect(r.caParSalarie).toBe(200_00); // 1 M€ / 5 000 salariés = 200 €
    expect(r.dilution).toBeCloseTo(0.02);
  });
  it("renvoie null sans donnée ou avec un diviseur nul (résultat net négatif, pas d'effectif)", () => {
    const r = calculerRatios({ exercice: 2024, source: "manuel", resultatNet: -5, fluxOperationnel: 10, effectifs: 0, chiffreAffaires: 10 });
    expect(r.conversionResultat).toBeNull();
    expect(r.caParSalarie).toBeNull();
    expect(r.dilution).toBeNull();
  });
});


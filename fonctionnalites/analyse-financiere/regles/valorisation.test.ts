import { describe, expect, it } from "vitest";
import { dcfFourchette, multiples } from "./valorisation";
import type { ChiffresExercice } from "./types";

const c: ChiffresExercice = {
  exercice: 2024, source: "manuel",
  resultatExploitation: 150_000_00, resultatNetPartGroupe: 100_000_00, nombreActions: 1_000_000,
  detteFinanciere: 600_000_00, tresorerie: 200_000_00, fluxOperationnel: 180_000_00, investissements: 80_000_00,
  dividendesVerses: 40_000_00,
};

describe("multiples", () => {
  it("PER, VE/EBIT, rendements à partir d'un cours saisi", () => {
    const m = multiples(c, 2000_00); // 2 000 € l'action ; 1 M d'actions
    expect(m.capitalisation).toBe(2_000_000_000_00);
    expect(m.valeurEntreprise).toBe(2_000_400_000_00 / 1); // capi + dette nette 400 k€
    expect(m.per).toBeCloseTo(2_000_000_000_00 / 100_000_00);
    expect(m.veSurEbit).toBeCloseTo(2_000_400_000_00 / 150_000_00);
    expect(m.rendementFcf).toBeCloseTo(100_000_00 / 2_000_000_000_00);
    expect(m.rendementDividende).toBeCloseTo(40_000_00 / 2_000_000_000_00);
  });

  it("sans nombre d'actions ou sans cours, tout est null", () => {
    expect(multiples({ ...c, nombreActions: undefined }, 100).per).toBeNull();
    expect(multiples(c, 0).per).toBeNull();
  });

  it("PER null si résultat négatif", () => {
    expect(multiples({ ...c, resultatNetPartGroupe: -5_00 }, 100_00).per).toBeNull();
  });
});

describe("DCF", () => {
  const base = { fluxBase: 100_00 * 1000, croissance: 0.05, tauxActualisation: 0.09, croissanceTerminale: 0.02, annees: 5, detteNette: 0, nombreActions: 1000 };

  it("donne une fourchette ordonnée bas <= central <= haut", () => {
    const f = dcfFourchette(base, { croissance: 0.02, taux: 0.01 })!;
    expect(f.bas.valeurParAction).toBeLessThan(f.central.valeurParAction);
    expect(f.central.valeurParAction).toBeLessThan(f.haut.valeurParAction);
  });

  it("valeur centrale cohérente avec un calcul à la main", () => {
    const f = dcfFourchette({ ...base, croissance: 0, annees: 1, croissanceTerminale: 0, tauxActualisation: 0.1 }, { croissance: 0, taux: 0 })!;
    // flux 1 = 100 000 ; VT = 100 000 / 0,1 = 1 000 000 ; (100 000 + 1 000 000) / 1,1 = 1 000 000
    expect(f.central.valeurEntreprise).toBe(10 * base.fluxBase);
  });

  it("refuse un taux d'actualisation inférieur ou égal à la croissance terminale", () => {
    expect(dcfFourchette({ ...base, tauxActualisation: 0.02 }, { croissance: 0, taux: 0 })).toBeNull();
  });

  it("refuse un flux de base nul ou négatif", () => {
    expect(dcfFourchette({ ...base, fluxBase: -1 }, { croissance: 0, taux: 0 })).toBeNull();
  });
});

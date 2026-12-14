import { describe, expect, it } from "vitest";
import { historique, tendance } from "./historique";
import type { ChiffresExercice } from "./types";

const ex = (exercice: number, ca: number, ebit: number): ChiffresExercice => ({ exercice, source: "esef", chiffreAffaires: ca, resultatExploitation: ebit });

describe("tendance", () => {
  it("détecte hausse, baisse et stabilité", () => {
    expect(tendance([0.1, 0.12, 0.15])).toBe("hausse");
    expect(tendance([0.3, 0.2])).toBe("baisse");
    expect(tendance([0.2, 0.205])).toBe("stable");
  });
  it("ignore les valeurs absentes et exige deux valeurs connues", () => {
    expect(tendance([null, 1, null, 2])).toBe("hausse");
    expect(tendance([null, 1, null])).toBeNull();
    expect(tendance([])).toBeNull();
  });
});

describe("historique", () => {
  const exercices = [ex(2020, 100_00, 10_00), ex(2021, 120_00, 18_00), ex(2022, 150_00, 30_00), ex(2023, 150_00, 30_00), ex(2024, 180_00, 36_00), ex(2025, 200_00, 40_00)];
  it("garde les 5 derniers exercices, du plus ancien au plus récent", () => {
    const h = historique(exercices);
    expect(h.exercices).toEqual([2021, 2022, 2023, 2024, 2025]);
  });
  it("calcule la croissance avec l'exercice précédent, même hors fenêtre", () => {
    const h = historique(exercices);
    const croissance = h.lignes.find((l) => l.cle === "croissanceCa")!;
    expect(croissance.valeurs[0]).toBeCloseTo(0.2); // 2021 : 120 / 100
    expect(croissance.valeurs[2]).toBeCloseTo(0); // 2023 : 150 / 150
  });
  it("laisse null ce qui manque et ne donne pas de tendance sans données", () => {
    const h = historique(exercices);
    const dette = h.lignes.find((l) => l.cle === "detteNetteSurEbitda")!;
    expect(dette.valeurs.every((v) => v === null)).toBe(true);
    expect(dette.tendance).toBeNull();
    expect(h.lignes.find((l) => l.cle === "margeOperationnelle")!.tendance).toBe("hausse");
  });
});

import { describe, expect, it } from "vitest";
import { coutCentimes, decisionBudget, estimerCoutAnalyse, moisDe } from "./budget";

describe("budget IA", () => {
  it("calcule le coût en centimes à partir des tokens (arrondi au centime supérieur)", () => {
    // 1 M entrée = 200 c ; 1 M sortie = 1000 c ; 1 M cache = 10 c
    expect(coutCentimes({ entree: 1_000_000, sortie: 0, cacheLecture: 0 })).toBe(200);
    expect(coutCentimes({ entree: 0, sortie: 1_000_000, cacheLecture: 0 })).toBe(1000);
    expect(coutCentimes({ entree: 100_000, sortie: 5_000, cacheLecture: 0 })).toBe(25); // 20 + 5
    expect(coutCentimes({ entree: 1, sortie: 0, cacheLecture: 0 })).toBe(1);
    expect(coutCentimes({ entree: 0, sortie: 0, cacheLecture: 0 })).toBe(0);
  });
  it("estime le coût avant lancement, borné au nombre de pages maximal", () => {
    const e = estimerCoutAnalyse(500);
    expect(e.pagesEnvoyees).toBe(90);
    expect(e.coutCentimes).toBeGreaterThan(0);
    expect(estimerCoutAnalyse(10).pagesEnvoyees).toBe(10);
  });
  it("bloque au-delà du plafond, en comptant l'estimation de l'analyse à lancer", () => {
    expect(decisionBudget({ depenseMois: 9_000, plafond: 10_000, estimation: 500 }).autorise).toBe(true);
    const d = decisionBudget({ depenseMois: 9_800, plafond: 10_000, estimation: 500 });
    expect(d.autorise).toBe(false);
    expect(d.raison).toMatch(/plafond/i);
    expect(decisionBudget({ depenseMois: 0, plafond: 0, estimation: 1 }).autorise).toBe(false);
  });
  it("le mois est AAAA-MM en UTC", () => {
    expect(moisDe(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
    expect(moisDe(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
});

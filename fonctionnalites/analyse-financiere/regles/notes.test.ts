import { describe, expect, it } from "vitest";
import { ecartAuSecteur, mediane, multiplesSecteur, resumeDirigeants } from "./notes";

describe("médiane et multiples du secteur", () => {
  it("calcule la médiane (impair, pair, vide)", () => {
    expect(mediane([3, 1, 2])).toBe(2);
    expect(mediane([1, 2, 3, 10])).toBe(2.5);
    expect(mediane([])).toBeNull();
  });
  it("ignore les multiples absents ou négatifs et compte les concurrents retenus", () => {
    const s = multiplesSecteur([
      { nom: "A", per: 20, veSurEbit: 14, date: "2026-12-01" },
      { nom: "B", per: 30, date: "2026-12-01" },
      { nom: "C", per: -5, veSurEbit: 10, date: "2026-12-01" },
    ]);
    expect(s.per).toEqual({ mediane: 25, nombre: 2 });
    expect(s.veSurEbit).toEqual({ mediane: 12, nombre: 2 });
    expect(multiplesSecteur([]).per).toBeNull();
  });
});

describe("écart au secteur", () => {
  it("donne l'écart relatif à la médiane", () => {
    expect(ecartAuSecteur(30, 25)).toBeCloseTo(0.2);
    expect(ecartAuSecteur(20, 25)).toBeCloseTo(-0.2);
  });
  it("renvoie null si une donnée manque ou n'est pas positive", () => {
    expect(ecartAuSecteur(null, 25)).toBeNull();
    expect(ecartAuSecteur(20, undefined)).toBeNull();
    expect(ecartAuSecteur(-3, 25)).toBeNull();
    expect(ecartAuSecteur(20, 0)).toBeNull();
  });
});

describe("opérations des dirigeants", () => {
  const ops = [
    { date: "2026-03-01", nom: "X", sens: "achat" as const, montantCentimes: 100_000_00 },
    { date: "2026-06-01", nom: "Y", sens: "vente" as const },
    { date: "2025-01-01", nom: "Z", sens: "vente" as const, montantCentimes: 5_000_00 },
  ];
  it("compte achats et ventes depuis une date et signale les montants inconnus", () => {
    const r = resumeDirigeants(ops, "2026-01-01");
    expect(r).toEqual({ achats: 1, ventes: 1, montantAchatsCentimes: 100_000_00, montantVentesCentimes: 0, montantsManquants: 1 });
  });
});

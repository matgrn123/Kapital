import { describe, expect, it } from "vitest";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier } from "../calculs.js";
import { calculerTeg, echeancierPret, genererEcheancierInFine, interetsTotaux } from "./echeancier.js";
import { situationComptable, type LigneGrandLivre } from "./situation.js";

describe("échéancier in fine", () => {
  it("ne paie que les intérêts, puis tout le capital à la dernière échéance", () => {
    const e = genererEcheancierInFine(centimes(1_200_000), 0.06, 12);
    expect(e).toHaveLength(12);
    expect(e[0]!.montant).toBe(6_000);
    expect(e[0]!.amortissement).toBe(0);
    expect(e[10]!.capitalRestantApres).toBe(1_200_000);
    expect(e[11]!.montant).toBe(1_206_000);
    expect(e[11]!.capitalRestantApres).toBe(0);
    expect(e.reduce((s, x) => s + x.amortissement, 0)).toBe(1_200_000);
    expect(e.every((x) => Number.isInteger(x.montant))).toBe(true);
  });

  it("coûte plus d'intérêts qu'un amortissable au même taux", () => {
    const inFine = interetsTotaux(echeancierPret(centimes(1_000_000), 0.05, 36, "in_fine"));
    const amort = interetsTotaux(echeancierPret(centimes(1_000_000), 0.05, 36, "amortissable"));
    expect(inFine).toBeGreaterThan(amort);
  });

  it("par défaut, l'échéancier est amortissable (prêts d'avant le chantier C)", () => {
    expect(echeancierPret(centimes(500_000), 0.04, 24)).toEqual(genererEcheancier(centimes(500_000), 0.04, 24));
  });

  it("refuse capital nul, durée non entière, taux négatif", () => {
    expect(() => genererEcheancierInFine(centimes(0), 0.05, 12)).toThrow();
    expect(() => genererEcheancierInFine(centimes(100), 0.05, 1.5)).toThrow();
    expect(() => genererEcheancierInFine(centimes(100), -0.01, 12)).toThrow();
  });
});

describe("TEG", () => {
  it("sans frais, le TEG retombe sur le taux nominal", () => {
    const e = genererEcheancier(centimes(1_000_000), 0.05, 36);
    expect(calculerTeg(1_000_000, e)).toBeCloseTo(0.05, 3);
  });

  it("les frais payés à la signature font monter le TEG au-dessus du taux", () => {
    const e = genererEcheancier(centimes(1_000_000), 0.05, 36);
    const teg = calculerTeg(1_000_000 - 20_000, e);
    expect(teg).toBeGreaterThan(0.06);
    expect(teg).toBeLessThan(0.07);
  });

  it("est déterministe et nul dans les cas dégénérés", () => {
    const e = genererEcheancier(centimes(1_000_000), 0.05, 36);
    expect(calculerTeg(980_000, e)).toBe(calculerTeg(980_000, e));
    expect(calculerTeg(0, e)).toBe(0);
    expect(calculerTeg(100, [])).toBe(0);
  });
});

describe("situation comptable lue dans le grand livre", () => {
  const l = (compte: string, sens: "debit" | "credit", montant_centimes: number, mois_jeu: number): LigneGrandLivre => ({
    compte,
    sens,
    montant_centimes,
    mois_jeu,
  });

  it("calcule fonds propres, chiffre d'affaires et résultat sur 12 mois, actifs gageables et ancienneté", () => {
    const lignes = [
      l("512", "debit", 2_000_000, 100),
      l("101", "credit", 2_000_000, 100), // capital
      l("411", "debit", 500_000, 102),
      l("707", "credit", 500_000, 102), // vente ancienne (hors 12 mois)
      l("512", "debit", 300_000, 118),
      l("707", "credit", 300_000, 118), // vente récente
      l("601", "debit", 100_000, 118),
      l("512", "credit", 100_000, 118),
      l("31", "debit", 40_000, 118),
      l("512", "credit", 40_000, 118),
      l("2154", "debit", 200_000, 110),
      l("512", "credit", 200_000, 110),
      l("681", "debit", 50_000, 117),
      l("2815", "credit", 50_000, 117),
    ];
    const s = situationComptable(lignes, 120);
    expect(s.fondsPropres).toBe(2_000_000 + 500_000 + 300_000 - 100_000 - 50_000);
    expect(s.chiffreAffaires12Mois).toBe(300_000);
    expect(s.resultat12Mois).toBe(300_000 - 100_000 - 50_000);
    expect(s.valeurStocks).toBe(40_000);
    expect(s.valeurMateriel).toBe(150_000);
    expect(s.valeurLocauxPossedes).toBe(0);
    expect(s.ancienneteMois).toBe(20);
  });

  it("lit le capital, et l'EBE, la CAF, le chiffre d'affaires et les charges des mois clos ramenés à un an", () => {
    // Société créée au mois 10, on est au mois 13 : 3 mois clos (10, 11, 12) ; le mois 13 est en cours.
    const lignes = [
      l("512", "debit", 2_000_000, 10),
      l("101", "credit", 2_000_000, 10),
      l("707", "credit", 600_000, 11),
      l("512", "debit", 600_000, 11),
      l("601", "debit", 300_000, 11),
      l("512", "credit", 300_000, 11),
      l("641", "debit", 150_000, 12),
      l("512", "credit", 150_000, 12),
      l("661", "debit", 15_000, 12), // intérêts : dans la CAF, pas dans l'EBE
      l("512", "credit", 15_000, 12),
      l("681", "debit", 30_000, 12), // amortissement : ni dans l'EBE, ni dans la CAF, ni dans les charges courantes
      l("2815", "credit", 30_000, 12),
      l("707", "credit", 999_999, 13), // mois en cours : ignoré
      l("512", "debit", 999_999, 13),
    ];
    const s = situationComptable(lignes, 13);
    expect(s.capitalSocial).toBe(2_000_000);
    expect(s.moisClos).toBe(3);
    expect(s.chiffreAffairesAnnuelClos).toBe(2_400_000); // 600 000 × 12 / 3
    expect(s.ebeAnnuelClos).toBe((600_000 - 300_000 - 150_000) * 4);
    expect(s.cafAnnuelClos).toBe((600_000 - 300_000 - 150_000 - 15_000) * 4);
    expect(s.chargesMensuellesCloses).toBe(Math.round((300_000 + 150_000 + 15_000) / 3));
  });

  it("au-delà de 12 mois clos, ne garde que les 12 derniers", () => {
    const lignes = [l("101", "credit", 100, 0), l("512", "debit", 100, 0), l("707", "credit", 1_200, 5), l("512", "debit", 1_200, 5), l("707", "credit", 2_400, 30), l("512", "debit", 2_400, 30)];
    const s = situationComptable(lignes, 31);
    expect(s.moisClos).toBe(31);
    expect(s.chiffreAffairesAnnuelClos).toBe(2_400);
  });

  it("sans écriture : tout à zéro", () => {
    const s = situationComptable([], 7);
    expect(s.fondsPropres).toBe(0);
    expect(s.ancienneteMois).toBe(0);
    expect(s.moisClos).toBe(0);
    expect(s.cafAnnuelClos).toBe(0);
    expect(s.chargesMensuellesCloses).toBe(0);
  });
});

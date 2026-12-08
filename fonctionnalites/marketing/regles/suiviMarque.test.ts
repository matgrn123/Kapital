import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes } from "../../../noyau/regles/types/primitifs.js";
import { coefficientsMarketingDepuisParametres, effetAction, fluxMarque, retrouverNotoriete } from "./jauges.js";
import {
  estimationJauge,
  historiqueMarque,
  malusPromotionExcessive,
  reglesSuiviMarqueDepuisParametres,
  tendance,
} from "./suiviMarque.js";

const params = chargerParametresV1();
const c = coefficientsMarketingDepuisParametres(params);
const r = reglesSuiviMarqueDepuisParametres(params);

describe("paramètres du suivi de la marque", () => {
  it("lit la tranche d'estimation, la fenêtre, le seuil et le malus des promotions", () => {
    expect(r.largeurTranche).toBe(10);
    expect(r.fenetrePromotionsMois).toBe(3);
    expect(r.seuilPromotions).toBe(2);
    expect(r.malusDesirabilitePromotion).toBe(3);
  });
});

describe("estimation d'une jauge (sans étude de marché)", () => {
  it("donne la tranche de 10 points qui contient la valeur", () => {
    expect(estimationJauge(34.2, r)).toEqual({ min: 30, max: 40, milieu: 35 });
    expect(estimationJauge(0, r)).toEqual({ min: 0, max: 10, milieu: 5 });
  });

  it("100 tombe dans la dernière tranche, jamais au-delà", () => {
    expect(estimationJauge(100, r)).toEqual({ min: 90, max: 100, milieu: 95 });
  });

  it("deux valeurs proches dans la même tranche donnent la même estimation", () => {
    expect(estimationJauge(31, r)).toEqual(estimationJauge(39.9, r));
  });

  it("borne une valeur hors de 0 à 100", () => {
    expect(estimationJauge(-3, r).min).toBe(0);
    expect(estimationJauge(140, r).max).toBe(100);
  });
});

describe("malus des promotions trop fréquentes", () => {
  it("aucun malus tant que le seuil n'est pas dépassé", () => {
    expect(malusPromotionExcessive(0, r)).toBe(0);
    expect(malusPromotionExcessive(1, r)).toBe(0);
  });

  it("la troisième promotion de la fenêtre coûte des points de désirabilité en plus", () => {
    // 2 promotions déjà passées : la nouvelle est la 3e, au-delà du seuil de 2.
    expect(malusPromotionExcessive(2, r)).toBe(3);
    expect(malusPromotionExcessive(5, r)).toBe(3);
  });

  it("refuse un nombre de promotions négatif ou non entier", () => {
    expect(() => malusPromotionExcessive(-1, r)).toThrow();
    expect(() => malusPromotionExcessive(1.5, r)).toThrow();
  });
});

describe("historique de la marque sur 12 mois (recalculé à rebours)", () => {
  it("sans action, les mois passés sont plus hauts : la marque s'est usée", () => {
    const h = historiqueMarque({ notoriete: 40, desirabilite: 40 }, 10, new Map(), 12, c);
    expect(h).toHaveLength(11);
    expect(h[10]).toEqual({ mois: 10, notoriete: 40, desirabilite: 40 });
    expect(h[9]!.mois).toBe(9);
    expect(h[9]!.notoriete).toBeCloseTo(retrouverNotoriete(40, 1, c), 5);
    // Ordre chronologique, du plus ancien au mois en cours.
    const h12 = historiqueMarque({ notoriete: 40, desirabilite: 40 }, 20, new Map(), 12, c);
    expect(h12.map((p) => p.mois)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });

  it("ne remonte pas avant le mois 0", () => {
    const h = historiqueMarque({ notoriete: 20, desirabilite: 10 }, 3, new Map(), 12, c);
    expect(h.map((p) => p.mois)).toEqual([0, 1, 2, 3]);
  });

  it("retire l'effet des actions du mois pour retrouver le mois d'avant", () => {
    const pub = [{ action: "publicite" as const, montant: centimes(50_000) }];
    const debut = { notoriete: 20, desirabilite: 15 };
    const fin = fluxMarque(debut, 1, pub, c);
    const h = historiqueMarque(fin, 5, new Map([[5, pub]]), 2, c);
    expect(h[0]!.mois).toBe(4);
    expect(h[0]!.notoriete).toBeCloseTo(20, 5);
    expect(h[0]!.desirabilite).toBeCloseTo(15, 5);
    expect(effetAction(pub[0]!, c).deltaNotoriete).toBeGreaterThan(0);
  });

  it("reste entre 0 et 100", () => {
    const h = historiqueMarque({ notoriete: 99, desirabilite: 1 }, 30, new Map(), 12, c);
    for (const p of h) {
      expect(p.notoriete).toBeGreaterThanOrEqual(0);
      expect(p.notoriete).toBeLessThanOrEqual(100);
      expect(p.desirabilite).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("tendance du mois", () => {
  it("compare au mois d'avant avec une marge d'un point", () => {
    expect(tendance(40, 35)).toBe("hausse");
    expect(tendance(35, 40)).toBe("baisse");
    expect(tendance(40, 39.6)).toBe("stable");
  });
});

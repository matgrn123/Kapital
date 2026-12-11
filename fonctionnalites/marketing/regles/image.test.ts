import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes } from "../../../noyau/regles/types/primitifs.js";
import {
  effetImage,
  fluxImage,
  imageBrouillee,
  malusIncoherence,
  reglesImageDepuisParametres,
  resumeImage,
} from "./image.js";
import { coefficientsMarketingDepuisParametres } from "./jauges.js";

const params = chargerParametresV1();
const r = reglesImageDepuisParametres(params);
const c = coefficientsMarketingDepuisParametres(params);

describe("paramètres de l'image", () => {
  it("lit les poids des actions ; un axe sans paramètre vaut 0", () => {
    expect(r.poids.promotion.prixBas).toBe(1);
    expect(r.poids.promotion.luxe).toBe(0);
    expect(r.poids.publicite).toEqual({ luxe: 0, tendance: 0, ethique: 0, prixBas: 0 });
    expect(r.poids.reseaux_sociaux.tendance).toBe(1);
  });
});

describe("effet d'une action sur l'image", () => {
  it("une promotion pousse l'image vers les petits prix", () => {
    const e = effetImage({ action: "promotion", montant: centimes(100_000) }, r, c);
    expect(e.prixBas).toBeCloseTo(r.kAction * Math.log(1 + 1000), 6);
    expect(e.luxe).toBe(0);
  });

  it("une agence travaille avec le budget hors honoraires", () => {
    const e = effetImage({ action: "agence_publicite", montant: centimes(100_000) }, r, c);
    const utile = 1000 * (1 - c.actions.agence_publicite.tauxHonoraires);
    expect(e.luxe).toBeCloseTo(r.kAction * Math.log(1 + utile) * r.poids.agence_publicite.luxe, 6);
  });
});

describe("évolution de l'image", () => {
  it("sans produit ni action, l'image s'efface lentement", () => {
    const i = fluxImage({ luxe: 50, tendance: 50, ethique: 50, prixBas: 50 }, 1, [], null, r, c);
    expect(i.tendance).toBeCloseTo(50 * Math.exp(-r.decroissanceMois), 6);
  });

  it("des produits de mauvaise qualité tirent l'image vers les petits prix", () => {
    let i = fluxImage(undefined, 1, [], 20, r, c);
    for (let m = 0; m < 24; m++) i = fluxImage(i, 1, [], 20, r, c);
    expect(i.prixBas).toBeGreaterThan(50);
    expect(i.luxe).toBeLessThan(20);
  });

  it("change lentement : un mois ne retourne pas l'image", () => {
    const i = fluxImage({ luxe: 80, tendance: 0, ethique: 0, prixBas: 0 }, 1, [], 10, r, c);
    expect(i.luxe).toBeGreaterThan(60);
  });

  it("reste entre 0 et 100", () => {
    const grosses = Array.from({ length: 20 }, () => ({ action: "promotion" as const, montant: centimes(10_000_000) }));
    const i = fluxImage(undefined, 1, grosses, 60, r, c);
    expect(i.prixBas).toBe(100);
  });

  it("refuse une durée négative", () => {
    expect(() => fluxImage(undefined, -1, [], null, r, c)).toThrow();
  });
});

describe("image brouillée (luxe et petits prix à la fois)", () => {
  const brouillee = { luxe: 70, tendance: 10, ethique: 0, prixBas: 60 };
  it("coûte de la désirabilité chaque mois", () => {
    expect(imageBrouillee(brouillee, r)).toBe(true);
    expect(malusIncoherence(brouillee, 1, r)).toBe(r.malusIncoherenceMois);
    expect(malusIncoherence(brouillee, 0.5, r)).toBeCloseTo(r.malusIncoherenceMois / 2, 6);
  });

  it("aucun malus pour une image cohérente ou absente", () => {
    expect(malusIncoherence({ luxe: 80, tendance: 50, ethique: 0, prixBas: 10 }, 1, r)).toBe(0);
    expect(malusIncoherence(undefined, 1, r)).toBe(0);
  });
});

describe("phrase qui résume l'image", () => {
  it("nomme les axes forts, du plus fort au plus faible", () => {
    expect(resumeImage({ luxe: 0, tendance: 60, ethique: 0, prixBas: 40 }, r)).toBe("Marque tendance et accessible.");
  });

  it("une marque sans image le dit", () => {
    expect(resumeImage(undefined, r)).toMatch(/sans image/);
    expect(resumeImage({ luxe: 5, tendance: 5, ethique: 5, prixBas: 5 }, r)).toMatch(/sans image/);
  });

  it("signale une image brouillée", () => {
    expect(resumeImage({ luxe: 70, tendance: 0, ethique: 0, prixBas: 60 }, r)).toMatch(/brouillée/);
  });
});

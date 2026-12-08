import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes, idEntreprise } from "../types/primitifs.js";
import {
  adequationImage,
  attraitOffreEntreprise,
  bonusChoix,
  bonusImage,
  detailAttrait,
  partsDeMarche,
  reglesImageMarcheDepuisParametres,
  segmentDepuisParametres,
  type OffreEntreprise,
} from "./index.js";

const params = chargerParametresV1();
const r = reglesImageMarcheDepuisParametres(params);
const A = idEntreprise("A");
const B = idEntreprise("B");

function offre(id = A, extra: Partial<OffreEntreprise> = {}): OffreEntreprise {
  return { entreprise: id, qualite: 60, notoriete: 50, desirabilite: 50, presenceRevendeur: 0, prix: centimes(15000), ...extra };
}

describe("image dans le marché", () => {
  it("sans image, aucun effet (comme avant)", () => {
    expect(adequationImage(undefined, r.preferences.haut)).toBe(0);
    expect(bonusImage(undefined, "haut", r)).toBe(0);
  });

  it("le haut de gamme aime le luxe et fuit les petits prix", () => {
    const luxe = { luxe: 80, tendance: 0, ethique: 0, prixBas: 0 };
    const solde = { luxe: 0, tendance: 0, ethique: 0, prixBas: 80 };
    expect(bonusImage(luxe, "haut", r)).toBeGreaterThan(0);
    expect(bonusImage(solde, "haut", r)).toBeLessThan(0);
    expect(bonusImage(solde, "entree", r)).toBeGreaterThan(0);
  });

  it("à offre égale, la marque à l'image adaptée prend plus de parts", () => {
    const segment = segmentDepuisParametres(params, "haut", 15000);
    const parts = partsDeMarche(segment, [
      offre(A, { bonusImage: bonusImage({ luxe: 80, tendance: 0, ethique: 0, prixBas: 0 }, "haut", r) }),
      offre(B),
    ]);
    expect(parts.parts[A]!).toBeGreaterThan(parts.parts[B]!);
  });
});

describe("choix de la gamme", () => {
  it("un seul produit : pas de bonus ; plus de produits : un peu plus d'attrait", () => {
    expect(bonusChoix(1, r)).toBe(0);
    expect(bonusChoix(3, r)).toBeCloseTo(r.coefficientChoix * Math.log(3), 6);
    expect(bonusChoix(3, r)).toBeGreaterThan(bonusChoix(2, r));
  });
});

describe("détail de l'attrait", () => {
  it("la somme des morceaux vaut l'attrait de l'offre", () => {
    const segment = segmentDepuisParametres(params, "milieu", 6000);
    const o = offre(A, { prix: centimes(7000), presenceRevendeur: 1, bonusImage: 0.3, bonusChoix: 0.1 });
    const d = detailAttrait(o, segment);
    expect(d.total).toBeCloseTo(attraitOffreEntreprise(o, segment), 9);
    expect(d.prix).toBeLessThan(0);
    expect(d.image).toBe(0.3);
    expect(d.choix).toBe(0.1);
  });
});

import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { indexDuMois } from "../../../noyau/regles/moteur/temps.js";
import { coefficientsMarketingDepuisParametres } from "./jauges.js";
import {
  achatsReseauxParProduit,
  affichagesAchetes,
  cpmDuMois,
  effacerNotorieteReseaux,
  effetReseaux,
  notorieteApresCampagne,
  porteeCampagne,
  reglesReseauxDepuisParametres,
} from "./reseauxSociaux.js";

const params = chargerParametresV1();
const r = reglesReseauxDepuisParametres(params);
const c = coefficientsMarketingDepuisParametres(params);
const avril = indexDuMois(2027, 4);
const novembre = indexDuMois(2026, 11);
const janvier = indexDuMois(2027, 1);

describe("Réseaux sociaux : portée", () => {
  it("le prix pour 1 000 affichages suit la saison", () => {
    expect(cpmDuMois(avril, r)).toBe(r.cpmBase);
    expect(cpmDuMois(novembre, r)).toBeGreaterThan(r.cpmBase);
    expect(cpmDuMois(janvier, r)).toBeLessThan(r.cpmBase);
  });

  it("calcule affichages, personnes touchées, clics et achats", () => {
    const p = porteeCampagne(100_000, avril, r); // 1 000 € au prix de base
    expect(p.affichages).toBe(Math.floor((100_000 * 1000) / r.cpmBase));
    expect(p.personnes).toBe(Math.floor(p.affichages / r.repetitionMoyenne));
    expect(p.clics).toBe(Math.floor(p.affichages * r.tauxClic));
    expect(p.achats).toBeCloseTo(p.clics * r.tauxConversion, 9);
    expect(p.coutParPersonne).toBeCloseTo(100_000 / p.personnes, 9);
  });

  it("le même budget achète moins d'affichages en novembre", () => {
    expect(affichagesAchetes(100_000, novembre, r)).toBeLessThan(affichagesAchetes(100_000, avril, r));
  });
});

describe("Réseaux sociaux : saturation dans le mois", () => {
  it("trois campagnes font exactement l'effet d'une seule de la même taille", () => {
    const a = affichagesAchetes(10_000, avril, r);
    const e1 = effetReseaux(0, a, c, r);
    const e2 = effetReseaux(a, a, c, r);
    const e3 = effetReseaux(2 * a, a, c, r);
    const bloc = effetReseaux(0, 3 * a, c, r);
    expect(e1.deltaNotoriete + e2.deltaNotoriete + e3.deltaNotoriete).toBeCloseTo(bloc.deltaNotoriete, 9);
    expect(e3.deltaNotoriete).toBeLessThan(e1.deltaNotoriete);
  });

  it("au prix de base et sans campagne avant, l'effet est celui de l'ancienne règle", () => {
    const a = affichagesAchetes(10_000, avril, r);
    const e = effetReseaux(0, a, c, r);
    expect(e.deltaNotoriete).toBeCloseTo(c.actions.reseaux_sociaux.kNotoriete * Math.log(1 + 100), 6);
  });

  it("la cohérence du message multiplie l'effet", () => {
    const a = affichagesAchetes(10_000, avril, r);
    expect(effetReseaux(0, a, c, r, 0).deltaNotoriete).toBe(0);
    expect(effetReseaux(0, a, c, r, 1.2).deltaNotoriete).toBeCloseTo(1.2 * effetReseaux(0, a, c, r).deltaNotoriete, 9);
  });
});

describe("Réseaux sociaux : notoriété éphémère", () => {
  it("une part du gain rejoint la réserve, jamais au-delà de la notoriété", () => {
    const apres = notorieteApresCampagne({ notoriete: 20, notorieteReseaux: 0 }, 10, r);
    expect(apres.notoriete).toBe(30);
    expect(apres.notorieteReseaux).toBeCloseTo(10 * r.partNotorieteEphemere, 9);
    const plein = notorieteApresCampagne({ notoriete: 98, notorieteReseaux: 90 }, 10, r);
    expect(plein.notoriete).toBe(100);
    expect(plein.notorieteReseaux).toBeLessThanOrEqual(100);
  });

  it("la réserve s'efface de la même façon en un bloc ou en deux fois", () => {
    const bloc = effacerNotorieteReseaux(10, 1, r);
    const deux = effacerNotorieteReseaux(effacerNotorieteReseaux(10, 0.3, r), 0.7, r);
    expect(deux).toBeCloseTo(bloc, 12);
    expect(bloc).toBeLessThan(10 / 2);
  });
});

describe("Réseaux sociaux : ventes directes", () => {
  it("répartit les achats attendus entre les produits vendus en ligne", () => {
    const parProduit = achatsReseauxParProduit([100_000], avril, ["tshirt", "chemise"], r);
    const total = porteeCampagne(100_000, avril, r).achats;
    expect(parProduit.tshirt).toBeCloseTo(total / 2, 9);
    expect(parProduit.chemise).toBeCloseTo(total / 2, 9);
  });

  it("aucun produit vendu, aucun achat", () => {
    expect(achatsReseauxParProduit([100_000], avril, [], r)).toEqual({});
  });
});

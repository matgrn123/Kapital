import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { baissePrimeSurete, partPerteEffacee, primeApresSuretes, primeSansGarantie, reglesRisqueDepuis } from "./risque.js";

const r = reglesRisqueDepuis(chargerParametresV1());

describe("prime de risque = défaillance × perte en cas de défaut", () => {
  it("croît de A à E, d'environ 0 à 4 points sans garantie", () => {
    expect(primeSansGarantie("A", r)).toBeCloseTo(0.0002, 4);
    expect(primeSansGarantie("B", r)).toBeCloseTo(0.001, 3);
    expect(primeSansGarantie("C", r)).toBeCloseTo(0.005, 3);
    expect(primeSansGarantie("D", r)).toBeCloseTo(0.0171, 4);
    expect(primeSansGarantie("E", r)).toBeCloseTo(0.0396, 4);
  });

  it("une sûreté efface la part de la perte qu'elle rapporterait vendue en urgence", () => {
    // hypothèque sur tout le prêt : local vendu avec 25 % de décote → 75 % de la perte effacée
    expect(partPerteEffacee({ type: "hypotheque", montantCouvert: 1000 }, 1000, r)).toBeCloseTo(0.75);
    // gage du matériel sur la moitié du prêt, matériel vendu à 50 % → 25 %
    expect(partPerteEffacee({ type: "nantissement_materiel", montantCouvert: 500 }, 1000, r)).toBeCloseTo(0.25);
    // la garantie publique paie sa quotité
    expect(partPerteEffacee({ type: "garantie_publique", montantCouvert: 500 }, 1000, r)).toBeCloseTo(0.5);
  });

  it("la même garantie vaut bien plus pour une note faible que pour une bonne note", () => {
    const hyp = { type: "hypotheque" as const, montantCouvert: 1000 };
    expect(baissePrimeSurete("E", hyp, 1000, r)).toBeGreaterThan(20 * baissePrimeSurete("B", hyp, 1000, r));
  });

  it("plusieurs sûretés ne rendent jamais la prime négative", () => {
    const p = primeApresSuretes(
      "E",
      [
        { type: "hypotheque", montantCouvert: 1000 },
        { type: "caution_dirigeant", montantCouvert: 500 },
        { type: "garantie_publique", montantCouvert: 500 },
      ],
      1000,
      r,
    );
    expect(p).toBe(0);
    expect(primeApresSuretes("D", [], 1000, r)).toBe(primeSansGarantie("D", r));
  });
});

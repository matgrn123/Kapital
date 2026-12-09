import { describe, expect, it } from "vitest";
import {
  echelleRonde,
  eurosArrondis,
  fenetreLignes,
  libelleObjet,
  pasEtiquettes,
  phraseCauses,
  positionsJauge,
  valeurRatio,
} from "./affichage";

describe("affichage de la dette", () => {
  it("jauge : seuils et valeur placés sur une échelle de 1,5 × le seuil dangereux", () => {
    const p = positionsJauge(1, { surveiller: 1, danger: 2 });
    expect(p.seuilSurveiller).toBeCloseTo(33.333, 2);
    expect(p.seuilDanger).toBeCloseTo(66.667, 2);
    expect(p.valeur).toBeCloseTo(33.333, 2);
    expect(p.deborde).toBe(false);
    expect(positionsJauge(10, { surveiller: 1, danger: 2 })).toMatchObject({ valeur: 100, deborde: true });
    expect(positionsJauge(-1, { surveiller: 1, danger: 2 }).valeur).toBe(0);
  });

  it("graduations rondes qui couvrent le plus haut", () => {
    expect(echelleRonde(85_000)).toEqual({ max: 100_000, graduations: [0, 50_000, 100_000] });
    const e = echelleRonde(123_456);
    expect(e.max).toBeGreaterThanOrEqual(123_456);
    expect(e.graduations[0]).toBe(0);
    expect(e.graduations[e.graduations.length - 1]).toBe(e.max);
    expect(echelleRonde(0)).toEqual({ max: 1, graduations: [0, 1] });
  });

  it("fenêtre de l'échéancier autour de la prochaine échéance", () => {
    expect(fenetreLignes(8, 3, 12)).toEqual({ debut: 0, fin: 8 });
    expect(fenetreLignes(60, 10, 12)).toEqual({ debut: 8, fin: 20 });
    expect(fenetreLignes(60, 0, 12)).toEqual({ debut: 0, fin: 12 });
    expect(fenetreLignes(60, 59, 12)).toEqual({ debut: 48, fin: 60 });
    expect(fenetreLignes(60, -1, 12)).toEqual({ debut: 48, fin: 60 });
  });

  it("mots et unités", () => {
    expect(valeurRatio("anneesRemboursement", 1)).toBe("1,0 an");
    expect(valeurRatio("anneesRemboursement", 4.06)).toBe("4,1 ans");
    expect(valeurRatio("partCaRemboursements", 0.075)).toBe("7,5 %");
    expect(valeurRatio("detteSurFondsPropres", 0.8)).toBe("0,80");
    expect(libelleObjet("equipement")).toBe("Prêt d'équipement");
    expect(libelleObjet(null)).toBe("Prêt");
    expect(eurosArrondis(1_234_567).replace(/\s/g, " ")).toBe("12 346 €");
    expect(phraseCauses([])).toBeNull();
    expect(phraseCauses(["anneesRemboursement"])).toBe("Parce que ton activité rembourse lentement ta dette.");
    expect(phraseCauses(["detteSurFondsPropres", "anneesRemboursement", "partCaRemboursements"])).toMatch(
      /^Parce que .+, .+ et les échéances pèsent lourd sur tes ventes\.$/,
    );
    expect(pasEtiquettes(24)).toBe(3);
    expect(pasEtiquettes(5)).toBe(1);
  });
});

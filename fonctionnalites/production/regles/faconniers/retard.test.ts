import { describe, expect, it } from "vitest";
import { delaiAvecRetard, FACTEUR_RETARD, nombreDeGraine } from "./retard";

describe("nombreDeGraine", () => {
  it("est stable et dans [0, 1[", () => {
    expect(nombreDeGraine("abc")).toBe(nombreDeGraine("abc"));
    for (let i = 0; i < 200; i++) {
      const x = nombreDeGraine(`commande-${i}`);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it("répartit à peu près également", () => {
    let sous = 0;
    for (let i = 0; i < 4000; i++) if (nombreDeGraine(`soc-${i}|${1_700_000_000_000 + i * 977}`) < 0.5) sous++;
    expect(sous).toBeGreaterThan(1800);
    expect(sous).toBeLessThan(2200);
  });
});

describe("delaiAvecRetard", () => {
  it("fiabilité 1 : jamais en retard ; fiabilité 0 : toujours", () => {
    for (let i = 0; i < 50; i++) {
      expect(delaiAvecRetard(1, 1, `g${i}`)).toEqual({ enRetard: false, delaiHeures: 1 });
      expect(delaiAvecRetard(1, 0, `g${i}`)).toEqual({ enRetard: true, delaiHeures: FACTEUR_RETARD });
    }
  });

  it("la part de retards suit la fiabilité", () => {
    let retards = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) if (delaiAvecRetard(0.5, 0.8, `soc|${i}`).enRetard) retards++;
    expect(retards / n).toBeGreaterThan(0.17);
    expect(retards / n).toBeLessThan(0.23);
  });

  it("même graine, même résultat ; refuse un délai négatif", () => {
    expect(delaiAvecRetard(2, 0.8, "x")).toEqual(delaiAvecRetard(2, 0.8, "x"));
    expect(() => delaiAvecRetard(-1, 0.8, "x")).toThrow();
  });
});

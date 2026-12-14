import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes } from "../../../noyau/regles/types/primitifs.js";
import { comparatifLouerAcheter } from "./comparatif.js";

const PARAMS = chargerParametresV1();
const PETIT = chargerBatimentsV1().find((b) => b.id === "petit_atelier")!;

const ATELIER = {
  loyer: centimes(PETIT.loyer_mensuel_centimes),
  charges: centimes(PETIT.charges_mensuelles_centimes),
  prixAchat: centimes(PETIT.prix_achat_centimes),
  amenagement: centimes(PETIT.amenagement_centimes),
};

describe("comparatifLouerAcheter : le même local sur 24 mois", () => {
  // Mêmes chiffres que le calcul à la main de achat.test.ts (« louer ou acheter le même local
  // pendant 24 mois »), au taux de 4,15 % (€STR de secours 2,65 % + marge immobilier 1,5 %).
  const c = comparatifLouerAcheter({ ...ATELIER, tauxAnnuel: 0.0415, horizonMois: 24, params: PARAMS })!;

  it("louer : loyers, charges et amortissement de l'aménagement ; argent sorti avec le dépôt et la caution", () => {
    expect(c.mois).toBe(24);
    expect(c.coutLouer).toBe(2_600_000);
    expect(c.sortiesLouer).toBe(3_730_000);
  });

  it("acheter : intérêts, amortissements (avec les frais d'achat), entretien ; argent sorti avec apport, frais, aménagement", () => {
    expect(c.coutAcheter).toBe(2_086_213);
    expect(c.sortiesAcheter).toBe(5_418_144);
  });

  it("le local acheté vaut ce qui reste à amortir, la dette est le capital restant dû", () => {
    expect(c.valeurRestante).toBe(10_929_600);
    expect(c.detteRestante).toBe(7_917_669);
  });

  it("l'entrée à la signature d'un bail et le coût d'acheter comptant sont aussi donnés", () => {
    expect(c.entreeLouer).toBe(1_210_000);
    expect(c.entreeAcheter).toBe(3_480_000);
  });
});

describe("comparatifLouerAcheter : cas limites", () => {
  it("un horizon plus long que le prêt est ramené à la durée du prêt", () => {
    const c = comparatifLouerAcheter({ ...ATELIER, tauxAnnuel: 0.0415, horizonMois: 10_000, params: PARAMS })!;
    expect(c.mois).toBe(180);
    expect(c.detteRestante).toBe(0);
  });

  it("rien à comparer sans prêt (apport égal au prix) : null", () => {
    const sansPret = { ...PARAMS, achat_apport_minimal_ratio: { ...PARAMS["achat_apport_minimal_ratio"]!, valeur: 1 } };
    expect(comparatifLouerAcheter({ ...ATELIER, tauxAnnuel: 0.0415, horizonMois: 24, params: sansPret })).toBeNull();
  });

  it("en grande ville (prix × 1,6), louer et acheter coûtent plus cher", () => {
    const petite = comparatifLouerAcheter({ ...ATELIER, tauxAnnuel: 0.0415, horizonMois: 24, params: PARAMS })!;
    const grande = comparatifLouerAcheter({
      ...ATELIER,
      loyer: centimes(Math.round(ATELIER.loyer * 1.6)),
      charges: centimes(Math.round(ATELIER.charges * 1.6)),
      prixAchat: centimes(Math.round(ATELIER.prixAchat * 1.6)),
      tauxAnnuel: 0.0415,
      horizonMois: 24,
      params: PARAMS,
    })!;
    expect(grande.coutLouer).toBeGreaterThan(petite.coutLouer);
    expect(grande.coutAcheter).toBeGreaterThan(petite.coutAcheter);
  });
});

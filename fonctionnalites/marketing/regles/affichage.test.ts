import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import {
  bonusFrequentationBoutique,
  campagneAffichage,
  campagneReserveeDepuisDonnees,
  effetAffichage,
  reglesAffichageDepuisParametres,
  verifierCampagneAffichage,
} from "./affichage.js";
import { coefficientsMarketingDepuisParametres, verifierActionMarketing } from "./jauges.js";

const params = chargerParametresV1();
const r = reglesAffichageDepuisParametres(params);

describe("Affichage urbain : prix et contacts", () => {
  it("le prix suit le nombre d'affiches et de semaines", () => {
    const une = campagneAffichage({ reseau: "metro", affiches: 100, semaines: 1, reservee: true }, r);
    const quatre = campagneAffichage({ reseau: "metro", affiches: 100, semaines: 4, reservee: true }, r);
    expect(une.prix).toBe(r.reseaux.metro.prixAfficheSemaine * 100);
    expect(quatre.prix).toBe(4 * une.prix);
    expect(quatre.contacts).toBe(4 * une.contacts);
  });

  it("100 affiches de métro pendant une semaine coûtent 13 000 €, comme l'ancienne action", () => {
    expect(campagneAffichage({ reseau: "metro", affiches: 100, semaines: 1, reservee: true }, r).prix).toBe(1_300_000);
  });

  it("sans réservation, il ne reste que les moins bons emplacements : moins de contacts, même prix", () => {
    const reservee = campagneAffichage({ reseau: "abribus", affiches: 20, semaines: 2, reservee: true }, r);
    const vite = campagneAffichage({ reseau: "abribus", affiches: 20, semaines: 2, reservee: false }, r);
    expect(vite.prix).toBe(reservee.prix);
    expect(vite.contacts).toBe(Math.floor(reservee.contacts * (1 - r.malusDerniereMinute)));
    expect(vite.coutPourMilleContacts).toBeGreaterThan(reservee.coutPourMilleContacts);
  });
});

describe("Affichage urbain : règles", () => {
  it("abribus à l'étape 1, métro et grands panneaux à l'étape 2", () => {
    expect(verifierCampagneAffichage({ reseau: "abribus", affiches: 10, semaines: 1, reservee: false }, 1, r).ok).toBe(true);
    expect(verifierCampagneAffichage({ reseau: "metro", affiches: 50, semaines: 1, reservee: false }, 1, r).ok).toBe(false);
    expect(verifierCampagneAffichage({ reseau: "grands_panneaux", affiches: 10, semaines: 1, reservee: false }, 2, r).ok).toBe(true);
  });

  it("refuse trop peu d'affiches, trop de semaines", () => {
    expect(verifierCampagneAffichage({ reseau: "metro", affiches: 49, semaines: 1, reservee: false }, 3, r).ok).toBe(false);
    expect(verifierCampagneAffichage({ reseau: "metro", affiches: 50, semaines: r.semainesMax + 1, reservee: false }, 3, r).ok).toBe(false);
  });

  it("la plus petite campagne passe la règle générale des actions marketing", () => {
    const c = coefficientsMarketingDepuisParametres(params);
    const plusPetite = campagneAffichage({ reseau: "abribus", affiches: r.reseaux.abribus.affichesMin, semaines: 1, reservee: false }, r);
    expect(verifierActionMarketing({ action: "affichage_metro", montant: plusPetite.prix, etape: 1, coefficients: c }).ok).toBe(true);
  });
});

describe("Affichage urbain : effet", () => {
  it("plus de contacts, plus d'effet ; la cohérence du message multiplie l'effet", () => {
    const a = effetAffichage(1_000_000, "metro", r);
    const b = effetAffichage(2_000_000, "metro", r);
    expect(b.deltaNotoriete).toBeGreaterThan(a.deltaNotoriete);
    expect(effetAffichage(1_000_000, "metro", r, 0).deltaNotoriete).toBe(0);
  });

  it("une campagne de métro de 13 000 € garde à peu près l'effet de l'ancienne action", () => {
    const camp = campagneAffichage({ reseau: "metro", affiches: 100, semaines: 1, reservee: true }, r);
    const ancien = r.reseaux.metro.kNotoriete * Math.log(1 + 13_000);
    expect(effetAffichage(camp.contacts, "metro", r).deltaNotoriete).toBeCloseTo(ancien, 0);
  });
});

describe("Affichage urbain : autour de la boutique", () => {
  it("fait venir plus de monde, sans dépasser le plafond", () => {
    expect(bonusFrequentationBoutique(0, 2000, r)).toBe(0);
    const petit = bonusFrequentationBoutique(100_000, 2000, r);
    const gros = bonusFrequentationBoutique(100_000_000, 2000, r);
    expect(petit).toBeGreaterThan(0);
    expect(gros).toBeGreaterThan(petit);
    expect(gros).toBeLessThanOrEqual(r.bonusBoutiquePlafond);
  });
});

describe("Affichage urbain : campagne réservée", () => {
  it("relit l'effet enregistré, et refuse une donnée abîmée", () => {
    expect(campagneReserveeDepuisDonnees("a", { notoriete: 3, desirabilite: 1 })).toEqual({
      id: "a",
      deltaNotoriete: 3,
      deltaDesirabilite: 1,
    });
    expect(campagneReserveeDepuisDonnees("a", { notoriete: "x" })).toBeNull();
    expect(campagneReserveeDepuisDonnees("a", null)).toBeNull();
  });
});

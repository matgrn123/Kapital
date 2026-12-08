import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes } from "../../../noyau/regles/types/primitifs.js";
import {
  avertissementCoherence,
  avertissementVisible,
  coherence,
  consequencesScandale,
  multiplicateurCoherence,
  probaScandale,
  realiteDepuisCatalogue,
  reglesCoherenceDepuisParametres,
  tirerScandale,
} from "./coherence.js";

const r = reglesCoherenceDepuisParametres(chargerParametresV1());
const bonMarcheHorsNormes = { qualiteMoyenne: 30, prixRelatif: 0.7, esg: 25 };
const luxeResponsable = { qualiteMoyenne: 90, prixRelatif: 1.5, esg: 85 };

describe("cohérence entre le message et le produit", () => {
  it("produit bas de gamme hors normes + campagne écolo : démenti", () => {
    expect(coherence("ecolo", bonMarcheHorsNormes, r)).toBe(0);
    expect(multiplicateurCoherence(0, r)).toBe(0);
    expect(probaScandale(0, r)).toBe(r.probaScandaleMax);
  });

  it("le même produit peut assumer « petits prix » ou « tendance » sans exigence de normes", () => {
    expect(coherence("prix_bas", bonMarcheHorsNormes, r)).toBe(1);
    expect(coherence("tendance", bonMarcheHorsNormes, r)).toBe(1);
    expect(probaScandale(1, r)).toBe(0);
  });

  it("le luxe demande la qualité et le prix", () => {
    expect(coherence("luxe", luxeResponsable, r)).toBe(1);
    expect(coherence("luxe", { ...luxeResponsable, prixRelatif: 0.7 }, r)).toBe(0);
    expect(coherence("luxe", bonMarcheHorsNormes, r)).toBe(0);
  });

  it("écolo sans aucun achat connu : la promesse ne repose sur rien", () => {
    expect(coherence("ecolo", { ...luxeResponsable, esg: null }, r)).toBe(0);
  });

  it("effet : 0 si démenti, 1 au seuil, jusqu'à +20 % si tenu", () => {
    expect(multiplicateurCoherence(r.seuilBonus, r)).toBeCloseTo(1, 9);
    expect(multiplicateurCoherence(1, r)).toBeCloseTo(1 + r.bonusMax, 9);
    expect(multiplicateurCoherence(r.seuilBonus / 2, r)).toBeCloseTo(0.5, 9);
  });

  it("le scandale est tiré par graine et éclate 1 à 3 mois plus tard", () => {
    const tirages = Array.from({ length: 200 }, (_, rang) => tirerScandale(0, { societe: "A", mois: 10, rang }, r));
    const eclates = tirages.filter((m): m is number => m !== null);
    expect(eclates.length).toBeGreaterThan(60);
    expect(eclates.length).toBeLessThan(140);
    for (const m of eclates) {
      expect(m).toBeGreaterThanOrEqual(11);
      expect(m).toBeLessThanOrEqual(13);
    }
    expect(tirerScandale(0, { societe: "A", mois: 10, rang: 3 }, r)).toBe(tirages[3]);
    expect(tirerScandale(1, { societe: "A", mois: 10, rang: 3 }, r)).toBeNull();
  });

  it("greenwashing : amende de 80 % du coût de la campagne ; autre message : pas d'amende", () => {
    expect(consequencesScandale({ id: "x", message: "ecolo", montantCampagne: centimes(100_000) }, r).amende).toBe(80_000);
    expect(consequencesScandale({ id: "x", message: "luxe", montantCampagne: centimes(100_000) }, r).amende).toBe(0);
  });

  it("avertissement : toujours pendant l'apprentissage, ensuite seulement avec une étude récente", () => {
    expect(avertissementVisible(0, null, 5, r)).toBe(true);
    expect(avertissementVisible(1, null, 5, r)).toBe(false);
    expect(avertissementVisible(1, 4, 5, r)).toBe(true);
    expect(avertissementVisible(1, 5 - r.dureeEtudeMois, 5, r)).toBe(false);
    expect(avertissementCoherence("ecolo", 0, r)).toContain("greenwashing");
    expect(avertissementCoherence("tendance", 1, r)).toBeNull();
  });

  it("réalité tirée du catalogue", () => {
    const re = realiteDepuisCatalogue([{ qualite: 60, prixDirect: 3000 }, { qualite: 40, prixDirect: 1000 }, { qualite: 99, prixDirect: 0 }], 2000, 50);
    expect(re).toEqual({ qualiteMoyenne: 50, prixRelatif: 1, esg: 50 });
  });
});

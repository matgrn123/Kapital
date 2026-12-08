import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import {
  clientsRecuperes,
  disponibiliteDepuisDonnees,
  disponibiliteDuMois,
  joursDeStock,
  malusAttraitRupture,
  malusDesirabiliteRupture,
  niveauStock,
  reglesDisponibiliteDepuisParametres,
  rupturesProlongees,
  tauxRupture,
} from "./disponibilite.js";

const r = reglesDisponibiliteDepuisParametres(chargerParametresV1());

describe("disponibilité : bilan du mois", () => {
  const demande = { "tshirt|vente_directe": 100, "tshirt|revendeur": 50, "sac|vente_directe": 20, "sac|boutique": 40 };
  const servi = { "tshirt|vente_directe": 100, "tshirt|revendeur": 20, "sac|vente_directe": 20, "sac|boutique": 0 };

  it("additionne vente en ligne et revendeurs, sans la boutique", () => {
    const d = disponibiliteDuMois(demande, servi, 5, undefined, r);
    expect(d.mois).toBe(5);
    expect(d.produits["tshirt"]).toEqual({ demandees: 150, servies: 120, moisRupture: 1 });
    expect(d.produits["sac"]).toEqual({ demandees: 20, servies: 20, moisRupture: 0 });
    expect(tauxRupture(d.produits["tshirt"])).toBeCloseTo(0.2, 9);
  });

  it("compte les mois de rupture d'affilée, et repart de zéro après un trou", () => {
    const m5 = disponibiliteDuMois(demande, servi, 5, undefined, r);
    const m6 = disponibiliteDuMois(demande, servi, 6, m5, r);
    expect(m6.produits["tshirt"]!.moisRupture).toBe(2);
    expect(rupturesProlongees(m6, r)).toEqual(["tshirt"]);
    const m8 = disponibiliteDuMois(demande, servi, 8, m6, r);
    expect(m8.produits["tshirt"]!.moisRupture).toBe(1);
  });

  it("les clients s'en souviennent un seul mois", () => {
    const m5 = disponibiliteDuMois(demande, servi, 5, undefined, r);
    expect(malusAttraitRupture(m5, "tshirt", 6, r)).toBeCloseTo(0.2 * r.malusAttraitRupture, 9);
    expect(malusAttraitRupture(m5, "tshirt", 7, r)).toBe(0);
    expect(malusAttraitRupture(m5, "sac", 6, r)).toBe(0);
    expect(malusAttraitRupture(undefined, "tshirt", 6, r)).toBe(0);
  });

  it("trop de clients repartis les mains vides coûte de la désirabilité", () => {
    const peu = disponibiliteDuMois({ "a|vente_directe": 100 }, { "a|vente_directe": 90 }, 1, undefined, r);
    const beaucoup = disponibiliteDuMois({ "a|vente_directe": 100 }, { "a|vente_directe": 10 }, 1, undefined, r);
    expect(malusDesirabiliteRupture(peu, r)).toBe(0);
    expect(malusDesirabiliteRupture(beaucoup, r)).toBe(r.malusDesirabilite);
  });
});

describe("disponibilité : jours de stock", () => {
  it("convertit la demande du mois en jours couverts, avec alerte", () => {
    expect(joursDeStock(30, 90, r)).toBe(10);
    expect(joursDeStock(10, undefined, r)).toBeNull();
    expect(niveauStock(10, 30, r)).toBe("ok");
    expect(niveauStock(3, 10, r)).toBe("alerte");
    expect(niveauStock(null, 0, r)).toBe("rupture");
  });
});

describe("disponibilité : les clients perdus vont chez les concurrents", () => {
  const dispoA = { mois: 4, produits: { tshirt: { demandees: 100, servies: 40, moisRupture: 1 } } };
  const vendeurs = { tshirt: ["A", "B", "C"] };

  it("répartis à parts égales entre les autres vendeurs de la gamme et le reste du marché", () => {
    const b = clientsRecuperes({ entreprise: "B", gamme: "entree", produitsVendus: ["tshirt"] }, [{ entreprise: "A", gamme: "entree", dispo: dispoA }], vendeurs, 5);
    // 60 clients perdus, partagés entre B, C et la frange.
    expect(b["tshirt"]).toBeCloseTo(20, 9);
  });

  it("rien pour une autre gamme, un produit non vendu, un vieux mois ou soi-même", () => {
    const conc = [{ entreprise: "A", gamme: "entree", dispo: dispoA }];
    expect(clientsRecuperes({ entreprise: "B", gamme: "haut", produitsVendus: ["tshirt"] }, conc, vendeurs, 5)).toEqual({});
    expect(clientsRecuperes({ entreprise: "B", gamme: "entree", produitsVendus: ["sac"] }, conc, vendeurs, 5)).toEqual({});
    expect(clientsRecuperes({ entreprise: "B", gamme: "entree", produitsVendus: ["tshirt"] }, conc, vendeurs, 6)).toEqual({});
    expect(clientsRecuperes({ entreprise: "A", gamme: "entree", produitsVendus: ["tshirt"] }, conc, vendeurs, 5)).toEqual({});
  });

  it("valide la colonne lue en base", () => {
    expect(disponibiliteDepuisDonnees(dispoA)).toEqual(dispoA);
    expect(disponibiliteDepuisDonnees(null)).toBeUndefined();
    expect(disponibiliteDepuisDonnees({ mois: "x" })).toBeUndefined();
  });
});

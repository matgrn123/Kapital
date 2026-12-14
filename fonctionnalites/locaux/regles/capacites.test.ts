import { chargerBatimentsV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { capacitesDesLocaux } from "./capacites.js";

const CATALOGUE = chargerBatimentsV1();

describe("capacitesDesLocaux : ce que permettent les locaux de la société", () => {
  it("aucun local : rien (aucun poste, aucun stock, aucune place)", () => {
    expect(capacitesDesLocaux([], CATALOGUE)).toEqual({
      nombreLocaux: 0,
      postesMax: 0,
      stockPieces: 0,
      placesBureau: 0,
      bonusCadence: 0,
      aUneUsine: false,
    });
  });

  it("un atelier : 4 postes, 2 000 pièces, 1 place de bureau, pas de bonus, pas d'usine", () => {
    expect(capacitesDesLocaux([{ batimentId: "petit_atelier" }], CATALOGUE)).toEqual({
      nombreLocaux: 1,
      postesMax: 4,
      stockPieces: 2_000,
      placesBureau: 1,
      bonusCadence: 0,
      aUneUsine: false,
    });
  });

  it("atelier + grande usine + petit bureau : les capacités s'additionnent", () => {
    const r = capacitesDesLocaux(
      [{ batimentId: "petit_atelier" }, { batimentId: "grande_usine" }, { batimentId: "petit_bureau" }],
      CATALOGUE,
    );
    expect(r.nombreLocaux).toBe(3);
    expect(r.postesMax).toBe(4 + 25);
    expect(r.stockPieces).toBe(2_000 + 20_000);
    expect(r.placesBureau).toBe(1 + 3 + 4);
    expect(r.aUneUsine).toBe(true);
  });

  it("le bonus de cadence est celui de l'usine, pondéré par ses postes parmi tous les postes", () => {
    // usine 25 postes à 20 % + atelier 4 postes à 0 % : (25 × 0,2) / 29
    const r = capacitesDesLocaux([{ batimentId: "petit_atelier" }, { batimentId: "grande_usine" }], CATALOGUE);
    expect(r.bonusCadence).toBeCloseTo(5 / 29, 10);
    // l'usine seule garde son bonus entier
    expect(capacitesDesLocaux([{ batimentId: "grande_usine" }], CATALOGUE).bonusCadence).toBeCloseTo(0.2, 10);
  });

  it("une boutique n'apporte ni poste ni place, mais du stock de vente", () => {
    const boutique = CATALOGUE.find((b) => b.categorie === "boutique")!;
    const r = capacitesDesLocaux([{ batimentId: boutique.id }], CATALOGUE);
    expect(r.postesMax).toBe(0);
    expect(r.placesBureau).toBe(0);
    expect(r.stockPieces).toBe(boutique.capacite_stock_pieces);
  });

  it("un local sans bâtiment du catalogue (ancienne ligne) est compté mais n'apporte rien", () => {
    const r = capacitesDesLocaux([{}, { batimentId: null }, { batimentId: "inconnu" }], CATALOGUE);
    expect(r.nombreLocaux).toBe(3);
    expect(r.postesMax).toBe(0);
    expect(r.aUneUsine).toBe(false);
  });
});

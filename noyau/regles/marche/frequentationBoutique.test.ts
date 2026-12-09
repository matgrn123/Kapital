import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import {
  nouveauPointDeVente,
  passantsReferenceBoutiques,
} from "../../../fonctionnalites/stock-ventes/regles/boutique/boutique.js";
import { finDuMoisMs } from "../moteur/temps.js";
import type { Entreprise } from "../types/entreprise.js";
import { centimes, idEntreprise, moisJeu } from "../types/primitifs.js";
import { facteurDemandeBoutique } from "./ventesMois.js";

// Ticket « Affichage urbain », amélioration 1 : les affiches autour d'une boutique y font venir
// plus de passants (bonus de fréquentation calculé au chargement, par point de vente).
const PARAMS = chargerParametresV1();
const BATIMENTS = chargerBatimentsV1();
const batiment = BATIMENTS.find((b) => b.id === "boutique_quartier_createurs")!;
const pdv = {
  ...nouveauPointDeVente({
    id: "pdv_1",
    batiment,
    mois: moisJeu(3),
    instantMs: finDuMoisMs(3) - 3_600_000,
    params: PARAMS,
    passantsReference: passantsReferenceBoutiques(BATIMENTS),
  }),
  stock: [],
};

function entreprise(o: Partial<Entreprise> = {}): Entreprise {
  return {
    id: idEntreprise("ent_affiche"),
    nom: "Affiche SAS",
    gamme: "milieu",
    etape: 2,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(0),
    stocksMatiere: [],
    stocksFinis: [],
    salaries: [],
    ateliers: [],
    marque: { notoriete: 50, desirabilite: 50 },
    prets: [],
    catalogue: [],
    pointsDeVente: [pdv],
    ...o,
  };
}

describe("boutique : fréquentation et affiches autour", () => {
  it("sans affiches, le facteur ne change pas ; avec, il monte du bonus", () => {
    const sans = facteurDemandeBoutique(entreprise(), moisJeu(4));
    expect(sans).toBeGreaterThan(0);
    const avec = facteurDemandeBoutique(entreprise({ bonusFrequentationBoutiques: { pdv_1: 0.2 } }), moisJeu(4));
    expect(avec).toBeCloseTo(sans * 1.2, 9);
  });

  it("un bonus pour une autre boutique n'a pas d'effet", () => {
    const sans = facteurDemandeBoutique(entreprise(), moisJeu(4));
    expect(facteurDemandeBoutique(entreprise({ bonusFrequentationBoutiques: { autre: 0.5 } }), moisJeu(4))).toBe(sans);
  });
});

import { describe, expect, it } from "vitest";
import type { Entreprise } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, idEntreprise, idMatiere, idProduit, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import { expositionSurete, lireCovenantsStockes, lireSuretesStockees, valeursPourSuretes } from "./garanties.js";

const ENT = {
  id: idEntreprise("e"),
  nom: "e",
  gamme: "milieu",
  etape: 2,
  proprietaire: { type: "pnj" },
  statut: "active",
  tresorerie: centimes(0),
  stocksMatiere: [{ matiere: idMatiere("lin"), quantite: 10, valeurTotale: centimes(30_000) }],
  stocksFinis: [{ produit: idProduit("p"), quantite: 5, valeurTotale: centimes(20_000) }],
  salaries: [],
  ateliers: [
    {
      surfaceM2: 50,
      loyerMensuel: centimes(0),
      modules: [],
      materiel: { valeurBrute: centimes(100_000), amortissementsCumules: centimes(40_000) },
      achat: {
        prixAchat: centimes(1_200_000),
        apport: centimes(300_000),
        chargesMensuelles: centimes(0),
        moisAchat: moisJeu(10),
        dureeAmortissementMois: 120,
      },
    },
  ],
  marque: { notoriete: 0, desirabilite: 0 },
  prets: [],
  catalogue: [],
} as unknown as Entreprise;

describe("valeursPourSuretes", () => {
  it("additionne stocks, matériel net et valeur nette des locaux", () => {
    expect(valeursPourSuretes(ENT, 22)).toEqual({ valeurStocks: 50_000, valeurMateriel: 60_000, valeurLocauxPossedes: 1_080_000 });
  });
});

describe("expositionSurete", () => {
  it("ne dépasse jamais ce qui reste dû", () => {
    const s = { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(500_000), cout: centimes(0) } as const;
    expect(expositionSurete(s, 200_000)).toBe(200_000);
    expect(expositionSurete(s, 900_000)).toBe(500_000);
  });
});

describe("lecture des colonnes jsonb", () => {
  it("garde les sûretés bien formées, écarte le reste", () => {
    expect(
      lireSuretesStockees([
        { type: "gage_stocks", obligatoire: true, baisseTaux: 0, montantCouvert: 1000, cout: 0 },
        { type: "inconnue", montantCouvert: 1 },
        { type: "hypotheque", montantCouvert: 1.5 },
        null,
      ]),
    ).toEqual([{ type: "gage_stocks", obligatoire: true, baisseTaux: 0, montantCouvert: 1000, cout: 0 }]);
    expect(lireSuretesStockees(undefined)).toEqual([]);
  });

  it("covenants", () => {
    expect(lireCovenantsStockes([{ type: "tresorerie_min", seuil: 5 }, { type: "x", seuil: 1 }, { type: "dette_sur_ebe_max" }])).toEqual([
      { type: "tresorerie_min", seuil: 5 },
    ]);
    expect(lireCovenantsStockes("n'importe quoi")).toEqual([]);
  });
});

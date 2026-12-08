import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import type { Entreprise } from "../types/entreprise.js";
import { centimes, idEntreprise, moisJeu } from "../types/primitifs.js";
import { cloturerMois } from "./cloture.js";
import { cumulVide } from "./donneesMois.js";

// Ticket « Cohérence » : un scandale tiré à l'action éclate à la clôture de son mois.
const PARAMS = chargerParametresV1();

function entreprise(): Entreprise {
  return {
    id: idEntreprise("ent_scandale"),
    nom: "Scandale SAS",
    gamme: "entree",
    etape: 1,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(10_000_000),
    stocksMatiere: [],
    stocksFinis: [],
    salaries: [],
    ateliers: [],
    marque: { notoriete: 40, desirabilite: 50 },
    prets: [],
    catalogue: [],
  };
}

const clore = (scandales: Parameters<typeof cloturerMois>[2]["scandales"]) =>
  cloturerMois(
    entreprise(),
    cumulVide(moisJeu(5), centimes(10_000_000)),
    { tvaAPayerCeMois: centimes(0), moisDecouvertConsecutifs: 0, ...(scandales ? { scandales } : {}) },
    PARAMS,
    moisJeu(5),
  );

describe("clôture : scandales", () => {
  it("greenwashing : amende (6712) de 80 % de la campagne, désirabilité en baisse, explication", () => {
    const sans = clore(undefined);
    const avec = clore([{ id: "a1", message: "ecolo", montantCampagne: centimes(200_000) }]);
    const amende = avec.ecritures.find((e) => e.id === "amende_greenwashing_5_a1");
    expect(amende?.lignes).toEqual([
      { compte: "6712", sens: "debit", montant: 160_000 },
      { compte: "512", sens: "credit", montant: 160_000 },
    ]);
    expect(avec.entrepriseApres.tresorerie).toBe(sans.entrepriseApres.tresorerie - 160_000);
    expect(avec.entrepriseApres.marque.desirabilite).toBe(sans.entrepriseApres.marque.desirabilite - 10);
    expect(avec.explications.some((x) => x.message.includes("greenwashing"))).toBe(true);
  });

  it("message luxe démenti : désirabilité en baisse, pas d'amende", () => {
    const avec = clore([{ id: "a2", message: "luxe", montantCampagne: centimes(200_000) }]);
    expect(avec.ecritures.some((e) => e.id.startsWith("amende_"))).toBe(false);
    expect(avec.entrepriseApres.marque.desirabilite).toBe(40);
  });
});

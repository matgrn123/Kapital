import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import type { Entreprise } from "../types/entreprise.js";
import { centimes, idEntreprise, moisJeu } from "../types/primitifs.js";
import { cloturerMois } from "./cloture.js";
import { cumulVide } from "./donneesMois.js";

// Ticket « Affichage urbain » : une campagne réservée démarre à la clôture du mois qui précède.
const PARAMS = chargerParametresV1();

function entreprise(): Entreprise {
  return {
    id: idEntreprise("ent_affichage"),
    nom: "Affiche SAS",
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

const clore = (campagnesReservees: Parameters<typeof cloturerMois>[2]["campagnesReservees"]) =>
  cloturerMois(
    entreprise(),
    cumulVide(moisJeu(5), centimes(10_000_000)),
    { tvaAPayerCeMois: centimes(0), moisDecouvertConsecutifs: 0, ...(campagnesReservees ? { campagnesReservees } : {}) },
    PARAMS,
    moisJeu(5),
  );

describe("clôture : campagnes d'affichage réservées", () => {
  it("ajoute l'effet enregistré à la marque et l'explique, sans écriture comptable", () => {
    const sans = clore(undefined);
    const avec = clore([
      { id: "c1", deltaNotoriete: 12, deltaDesirabilite: 3, image: { luxe: 0, tendance: 2, ethique: 0, prixBas: 1 } },
    ]);
    expect(avec.entrepriseApres.marque.notoriete).toBeCloseTo(sans.entrepriseApres.marque.notoriete + 12, 9);
    expect(avec.entrepriseApres.marque.desirabilite).toBeCloseTo(sans.entrepriseApres.marque.desirabilite + 3, 9);
    expect(avec.entrepriseApres.marque.image?.tendance).toBeCloseTo(2, 9);
    expect(avec.ecritures.length).toBe(sans.ecritures.length);
    expect(avec.explications.some((x) => x.cle === "affichage_reserve_c1")).toBe(true);
  });

  it("ne dépasse jamais 100", () => {
    const avec = clore([{ id: "c2", deltaNotoriete: 500, deltaDesirabilite: 500 }]);
    expect(avec.entrepriseApres.marque.notoriete).toBe(100);
    expect(avec.entrepriseApres.marque.desirabilite).toBe(100);
  });
});

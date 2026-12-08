import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes } from "../../../noyau/regles/types/primitifs.js";
import { segmentDepuisParametres, partsDeMarche } from "../../../noyau/regles/marche/attraction.js";
import { idEntreprise } from "../../../noyau/regles/types/primitifs.js";
import { effetDePoints, rapportMarketing, ventesEstimees, type ProduitVendu } from "./effetVentes.js";
import { coefficientsMarketingDepuisParametres } from "./jauges.js";

const params = chargerParametresV1();
const c = coefficientsMarketingDepuisParametres(params);
const produits: ProduitVendu[] = [{ produit: "tshirt", qualite: 50, prixDirect: 2000, prixRevendeur: 0 }];

describe("effet des jauges sur les ventes", () => {
  it("la notoriété filtre : une marque inconnue ne vend presque rien, une marque connue beaucoup plus", () => {
    const inconnue = ventesEstimees("entree", produits, { notoriete: 1, desirabilite: 50 }, 0, params).pieces;
    const connue = ventesEstimees("entree", produits, { notoriete: 50, desirabilite: 50 }, 0, params).pieces;
    expect(connue).toBeGreaterThan(inconnue * 20);
  });

  it("+10 de notoriété apporte une part de clients en plus, d'autant plus grande que la marque est petite", () => {
    const petite = effetDePoints("entree", produits, { notoriete: 10, desirabilite: 50 }, "notoriete", 10, 0, params);
    const grande = effetDePoints("entree", produits, { notoriete: 60, desirabilite: 50 }, "notoriete", 10, 0, params);
    expect(petite).toBeGreaterThan(grande);
    expect(grande).toBeGreaterThan(0);
  });

  it("une marque désirée fait moins fuir quand son prix est au-dessus du marché", () => {
    const segment = segmentDepuisParametres(params, "milieu", 6000);
    const offre = (desirabilite: number) => ({
      entreprise: idEntreprise("A"),
      qualite: 50,
      notoriete: 50,
      desirabilite,
      presenceRevendeur: 0,
      prix: centimes(9000),
    });
    const prixHautDesiree = partsDeMarche(segment, [offre(90)]).parts["A"]!;
    const prixRefDesiree = partsDeMarche({ ...segment, prixReference: centimes(9000) }, [offre(90)]).parts["A"]!;
    const prixHautMoyenne = partsDeMarche(segment, [offre(50)]).parts["A"]!;
    const prixRefMoyenne = partsDeMarche({ ...segment, prixReference: centimes(9000) }, [offre(50)]).parts["A"]!;
    // La perte due au prix est plus faible pour la marque désirée.
    expect(prixHautDesiree / prixRefDesiree).toBeGreaterThan(prixHautMoyenne / prixRefMoyenne);
  });

  it("rapport du mois : sans les actions, moins de clients ; sans action, aucun gain", () => {
    const marque = { notoriete: 30, desirabilite: 40 };
    const r = rapportMarketing("entree", produits, marque, [{ action: "publicite", montant: centimes(100_000) }], 0, params, c);
    expect(r.depense).toBe(100_000);
    expect(r.pointsNotoriete).toBeGreaterThan(0);
    expect(r.gainClients).toBeGreaterThan(0);
    expect(rapportMarketing("entree", produits, marque, [], 0, params, c).gainClients).toBe(0);
  });
});

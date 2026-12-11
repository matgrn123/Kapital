import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { comparerAuMarche, conseilsAttrait, type OffreJoueur } from "./attractivite.js";

const params = chargerParametresV1();

function offre(extra: Partial<OffreJoueur> = {}): OffreJoueur {
  return { gamme: "milieu", qualite: 50, prix: 6000, notoriete: 50, desirabilite: 50, presenceRevendeur: 0, nombreProduits: 1, ...extra };
}

describe("comparaison au marché", () => {
  it("une offre identique à la frange fait jeu égal", () => {
    const c = comparerAuMarche(offre(), params);
    expect(c.joueur.total).toBeCloseTo(c.marche.total, 9);
    expect(conseilsAttrait(offre(), c)).toEqual([]);
  });

  it("un prix trop haut est le premier conseil, avec l'écart en pourcentage", () => {
    const o = offre({ prix: 7800 });
    const conseils = conseilsAttrait(o, comparerAuMarche(o, params));
    expect(conseils[0]).toBe("Ton prix est 30 % au-dessus du prix de référence de ta gamme : c'est ce qui te coûte le plus de clients.");
  });

  it("nomme le point fort", () => {
    const o = offre({ qualite: 90 });
    const conseils = conseilsAttrait(o, comparerAuMarche(o, params));
    expect(conseils).toContain("Ton point fort : qualité.");
  });

  it("plusieurs produits ajoutent un peu d'attrait (le choix compte)", () => {
    const un = comparerAuMarche(offre(), params);
    const trois = comparerAuMarche(offre({ nombreProduits: 3 }), params);
    expect(trois.joueur.choix).toBeGreaterThan(un.joueur.choix);
  });

  it("l'image compte : une image de luxe aide en haut de gamme", () => {
    const sans = comparerAuMarche(offre({ gamme: "haut", prix: 15000 }), params);
    const luxe = comparerAuMarche(offre({ gamme: "haut", prix: 15000, image: { luxe: 80, tendance: 0, ethique: 0, prixBas: 0 } }), params);
    expect(luxe.joueur.image).toBeGreaterThan(sans.joueur.image);
  });
});

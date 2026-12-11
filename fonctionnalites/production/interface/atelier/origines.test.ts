import { describe, expect, it } from "vitest";
import { coutMoyenPondere, originesParProduit, type LigneGrandLivre } from "./origines";

const l = (ecriture_id: string, libelle: string, compte: string, sens: "debit" | "credit", montant: number): LigneGrandLivre => ({
  ecriture_id,
  libelle,
  compte,
  sens,
  montant_centimes: montant,
});

const ordres = new Map([
  ["o-pt", { faconnierId: "fac_pt", nom: "Confecção Porto" }],
  ["o-gros", { faconnierId: "gros_local", nom: "Grossiste (express)" }],
]);

describe("originesParProduit", () => {
  it("sépare atelier, façonniers et série de lancement, avec le coût moyen de chacun", () => {
    const lignes = [
      l("serie_lancement_prod_tshirt", "Série de lancement : 100 prod_tshirt", "35", "debit", 80_000),
      l("serie_lancement_prod_tshirt", "Série de lancement : 100 prod_tshirt", "512", "credit", 80_000),
      l("livraison_fac_3_o-pt", "Livraison façonnier prod_tshirt ×200", "35", "debit", 180_000),
      l("livraison_fac_3_o-pt", "Livraison façonnier prod_tshirt ×200", "31", "credit", 90_000),
      l("production_atelier_4_c1_prod_tshirt", "Production atelier prod_tshirt ×50", "35", "debit", 30_000),
      l("production_atelier_5_c1_prod_tshirt", "Production atelier prod_tshirt ×50", "35", "debit", 32_000),
      l("livraison_fac_4_o-gros", "Livraison façonnier prod_sac ×10", "35", "debit", 15_000),
      // Un retour client remet une pièce en stock : ce n'est pas une origine de production.
      l("retour_7", "Retour 1 prod_tshirt", "35", "debit", 900),
    ];
    const r = originesParProduit(lignes, ordres);
    const ts = r.get("prod_tshirt")!;
    // Les plus nombreuses d'abord ; à égalité, par ordre alphabétique.
    expect(ts.map((o) => o.cle)).toEqual(["fac_pt", "serie_lancement", "atelier"]);
    expect(ts[0]).toMatchObject({ nom: "Confecção Porto", pieces: 200, valeur: 180_000, coutParPiece: 900 });
    expect(ts[1]).toMatchObject({ pieces: 100, coutParPiece: 800 });
    expect(ts[2]).toMatchObject({ pieces: 100, valeur: 62_000, coutParPiece: 620 });
    expect(r.get("prod_sac")![0]).toMatchObject({ cle: "gros_local", coutParPiece: 1_500 });
  });

  it("un ordre inconnu reste un « façonnier » sans nom", () => {
    const r = originesParProduit([l("livraison_fac_1_inconnu", "Livraison façonnier prod_tshirt ×10", "35", "debit", 5_000)], new Map());
    expect(r.get("prod_tshirt")![0]).toMatchObject({ cle: "faconnier", nom: "Façonnier", coutParPiece: 500 });
  });
});

describe("coutMoyenPondere", () => {
  it("valeur du stock divisée par le nombre de pièces ; null si vide", () => {
    expect(coutMoyenPondere(400, 322_000)).toBe(805);
    expect(coutMoyenPondere(0, 0)).toBeNull();
  });
});

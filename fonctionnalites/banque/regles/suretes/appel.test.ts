import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import {
  enEquilibre,
  enregistrer,
  planComptableV1,
  soldeCompte,
  type GrandLivre,
} from "../../../../noyau/regles/comptabilite/index.js";
import type { Atelier, Entreprise, Pret } from "../../../../noyau/regles/types/entreprise.js";
import {
  centimes,
  idEntreprise,
  idMatiere,
  idPret,
  idProduit,
  moisJeu,
  type MoisJeu,
} from "../../../../noyau/regles/types/primitifs.js";
import type { SureteExigee, TypeSurete } from "../types.js";
import { appelerSuretes, COMPTES_APPEL_SURETES } from "./appel.js";
import { reglesSuretesDepuis } from "./regles.js";

const R = reglesSuretesDepuis(chargerParametresV1());
const MOIS: MoisJeu = moisJeu(120);

/**
 * Une entreprise de test et son grand livre, cohérents : 100 000 € de capital, un local acheté
 * 80 000 € (amorti sur 240 mois, acheté au mois 100), du matériel 20 000 € (5 000 amortis),
 * des stocks (matière 6 000 €, produits 4 000 €), un prêt de 50 000 € encore dû.
 */
function scenario(opts: { capitalRestant?: number } = {}) {
  const capitalRestant = opts.capitalRestant ?? 5_000_000;
  let gl: GrandLivre = planComptableV1();
  const e = (id: string, l: Array<[string, "debit" | "credit", number]>) => {
    gl = enregistrer(gl, {
      id,
      mois: moisJeu(100),
      libelle: id,
      lignes: l.map(([compte, sens, montant]) => ({ compte, sens, montant: centimes(montant) })),
    });
  };
  e("capital", [["512", "debit", 10_000_000], ["101", "credit", 10_000_000]]);
  e("pret", [["512", "debit", capitalRestant], ["164", "credit", capitalRestant]]);
  e("local", [["213", "debit", 8_000_000], ["512", "credit", 8_000_000]]);
  e("amort_local", [["681", "debit", 666_667], ["2813", "credit", 666_667]]); // 20 mois sur 240
  e("materiel", [["2154", "debit", 2_000_000], ["512", "credit", 2_000_000]]);
  e("amort_mat", [["681", "debit", 500_000], ["2815", "credit", 500_000]]);
  e("matiere", [["31", "debit", 600_000], ["512", "credit", 600_000]]);
  e("produits", [["35", "debit", 400_000], ["512", "credit", 400_000]]);

  const atelier: Atelier = {
    id: "local-1",
    surfaceM2: 80,
    loyerMensuel: centimes(0),
    modules: [],
    materiel: { valeurBrute: centimes(2_000_000), amortissementsCumules: centimes(500_000) },
    achat: {
      prixAchat: centimes(8_000_000),
      apport: centimes(2_000_000),
      chargesMensuelles: centimes(20_000),
      moisAchat: moisJeu(100),
      dureeAmortissementMois: 240,
    },
  };
  const pret: Pret = {
    id: idPret("pret-1"),
    objet: "immobilier",
    capitalInitial: centimes(6_000_000),
    capitalRestant: centimes(capitalRestant),
    tauxAnnuel: 0.04,
    dureeTotaleMois: 180,
    moisDebut: moisJeu(100),
  };
  const entreprise: Entreprise = {
    id: idEntreprise("ent-1"),
    nom: "Atelier test",
    gamme: "milieu",
    etape: 2,
    proprietaire: { type: "pnj" },
    statut: "en_difficulte",
    tresorerie: soldeCompte(gl, "512"),
    stocksMatiere: [{ matiere: idMatiere("lin"), quantite: 100, valeurTotale: centimes(600_000) }],
    stocksFinis: [{ produit: idProduit("chemise"), quantite: 40, valeurTotale: centimes(400_000) }],
    salaries: [],
    ateliers: [atelier],
    marque: { notoriete: 10, desirabilite: 10 },
    prets: [pret],
    catalogue: [],
  };
  return { gl, entreprise, pret };
}

function surete(type: TypeSurete, montantCouvert: number): SureteExigee {
  return { type, obligatoire: true, baisseTaux: 0, montantCouvert: centimes(montantCouvert), cout: centimes(0) };
}

function valeurStocks(e: Entreprise): number {
  return e.stocksMatiere.reduce((s, l) => s + l.valeurTotale, 0) + e.stocksFinis.reduce((s, l) => s + l.valeurTotale, 0);
}

describe("appelerSuretes", () => {
  it("sans sûreté : rien ne bouge, toute la dette reste due", () => {
    const { gl, entreprise, pret } = scenario();
    const r = appelerSuretes({ entreprise, pret, suretes: [], mois: MOIS, grandLivre: gl, regles: R });
    expect(r.ecritures).toEqual([]);
    expect(r.resteDu).toBe(5_000_000);
    expect(r.montantExigible).toBe(5_000_000);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("ajoute au grand livre les comptes qui manquent au plan V1", () => {
    const { gl, entreprise, pret } = scenario();
    const r = appelerSuretes({ entreprise, pret, suretes: [], mois: MOIS, grandLivre: gl, regles: R });
    for (const c of COMPTES_APPEL_SURETES) expect(r.grandLivre.comptes[c.numero]).toEqual(c);
  });

  it("hypothèque : le local est vendu avec décote, le prix va au prêteur, l'excédent revient, l'acheteur te le loue", () => {
    const { gl, entreprise, pret } = scenario({ capitalRestant: 3_000_000 });
    const r = appelerSuretes({
      entreprise,
      pret,
      suretes: [surete("hypotheque", 6_000_000)],
      mois: MOIS,
      grandLivre: gl,
      regles: R,
    });
    // VNC = 8 000 000 − 666 667 (20 mois / 240) = 7 333 333 ; prix = 75 % = 5 499 999
    const prix = Math.floor(7_333_333 * 0.75);
    expect(r.evenements[0]).toMatchObject({ type: "hypotheque", montantRealise: prix, montantImpute: 3_000_000, restitue: prix - 3_000_000 });
    expect(r.resteDu).toBe(0);
    expect(soldeCompte(r.grandLivre, "213")).toBe(0);
    expect(soldeCompte(r.grandLivre, "2813")).toBe(0);
    expect(soldeCompte(r.grandLivre, "164")).toBe(0);
    expect(r.entreprise.tresorerie).toBe(entreprise.tresorerie + prix - 3_000_000);
    expect(r.entreprise.tresorerie).toBe(soldeCompte(r.grandLivre, "512"));
    const local = r.entreprise.ateliers[0]!;
    expect(local.achat).toBeUndefined();
    expect(local.bail).toEqual({ depotGarantie: 0, chargesMensuelles: 20_000, moisSignature: MOIS, moisFin: null });
    expect(local.loyerMensuel).toBe(Math.round(prix * 0.0065));
    expect(r.entreprise.prets[0]!.capitalRestant).toBe(0);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("gage des stocks : saisit juste ce qu'il faut, stocks et bilan restent d'accord", () => {
    const { gl, entreprise, pret } = scenario({ capitalRestant: 300_000 });
    const r = appelerSuretes({ entreprise, pret, suretes: [surete("gage_stocks", 500_000)], mois: MOIS, grandLivre: gl, regles: R });
    const ev = r.evenements[0]!;
    expect(ev.montantImpute).toBe(300_000);
    // valeur saisie ≥ 300 000 / 0,6 = 500 000 sur 1 000 000 de stock : la moitié de chaque ligne
    expect(r.entreprise.stocksMatiere[0]).toMatchObject({ quantite: 50, valeurTotale: 300_000 });
    expect(r.entreprise.stocksFinis[0]).toMatchObject({ quantite: 20, valeurTotale: 200_000 });
    expect(valeurStocks(r.entreprise)).toBe(soldeCompte(r.grandLivre, "31") + soldeCompte(r.grandLivre, "35"));
    expect(ev.perte).toBe(500_000 - 300_000);
    expect(r.resteDu).toBe(0);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("gage des stocks borné au montant garanti : le reste du prix revient à l'entreprise", () => {
    const { gl, entreprise, pret } = scenario();
    const r = appelerSuretes({ entreprise, pret, suretes: [surete("gage_stocks", 200_000)], mois: MOIS, grandLivre: gl, regles: R });
    expect(r.evenements[0]!.montantImpute).toBe(200_000);
    expect(r.resteDu).toBe(5_000_000 - 200_000);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("gage du matériel : vendu avec décote, loué ensuite, plus d'amortissement possible", () => {
    const { gl, entreprise, pret } = scenario();
    const r = appelerSuretes({ entreprise, pret, suretes: [surete("nantissement_materiel", 5_000_000)], mois: MOIS, grandLivre: gl, regles: R });
    const prix = Math.floor(1_500_000 * 0.5);
    expect(r.evenements[0]).toMatchObject({ montantRealise: prix, montantImpute: prix, perte: 1_500_000 - prix });
    expect(soldeCompte(r.grandLivre, "2154")).toBe(0);
    expect(soldeCompte(r.grandLivre, "2815")).toBe(0);
    expect(r.entreprise.ateliers[0]!.materiel).toEqual({ valeurBrute: 0, amortissementsCumules: 0 });
    expect(r.entreprise.ateliers[0]!.loyerMensuel).toBe(Math.round(prix * 0.025));
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("paquet complet : réelles, puis caution, puis garant public sur la perte finale", () => {
    const { gl, entreprise, pret } = scenario({ capitalRestant: 6_000_000 });
    const suretes = [
      surete("garantie_publique", 3_000_000), // désordre volontaire : l'ordre légal est rétabli
      surete("caution_dirigeant", 1_000_000),
      surete("gage_stocks", 300_000),
      surete("nantissement_materiel", 1_000_000),
    ];
    const r = appelerSuretes({ entreprise, pret, suretes, mois: MOIS, grandLivre: gl, regles: R });
    expect(r.evenements.map((e) => e.type)).toEqual(["nantissement_materiel", "gage_stocks", "caution_dirigeant", "garantie_publique"]);
    const apresReelles = 6_000_000 - 750_000 - 300_000;
    const apresCaution = apresReelles - 1_000_000;
    expect(r.evenements[2]!.resteDuApres).toBe(apresCaution);
    expect(soldeCompte(r.grandLivre, "455")).toBe(1_000_000);
    // Garant : 50 % (3 000 000 / 6 000 000) de la perte finale ; la dette de l'entreprise ne baisse pas.
    expect(r.indemniteGarantPublic).toBe(Math.round(apresCaution * 0.5));
    expect(r.resteDu).toBe(apresCaution);
    expect(soldeCompte(r.grandLivre, "164")).toBe(apresCaution);
    expect(r.entreprise.prets[0]!.capitalRestant).toBe(apresCaution);
    expect(enEquilibre(r.grandLivre)).toBe(true);
    expect(new Set(r.ecritures.map((e) => e.id)).size).toBe(r.ecritures.length);
  });

  it("déterministe : deux appels identiques donnent le même résultat", () => {
    const { gl, entreprise, pret } = scenario();
    const entrees = { entreprise, pret, suretes: [surete("gage_stocks", 900_000), surete("caution_dirigeant", 900_000)], mois: MOIS, grandLivre: gl, regles: R };
    expect(appelerSuretes(entrees)).toEqual(appelerSuretes(entrees));
  });

  it("hypothèque sans local possédé : rien à saisir", () => {
    const { gl, entreprise, pret } = scenario();
    const sansLocal = { ...entreprise, ateliers: [] };
    const r = appelerSuretes({ entreprise: sansLocal, pret, suretes: [surete("hypotheque", 5_000_000)], mois: MOIS, grandLivre: gl, regles: R });
    expect(r.ecritures).toEqual([]);
    expect(r.evenements[0]!.message).toMatch(/rien à saisir/);
  });
});

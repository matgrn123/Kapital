import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import {
  enEquilibre,
  enregistrer,
  planComptableV1,
  soldeCompte,
  type GrandLivre,
} from "../../../../noyau/regles/comptabilite/index.js";
import type { EcritureComptable } from "../../../../noyau/regles/comptabilite/types.js";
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
import { prononcerDecheance, type PretDechu } from "../remboursement/finDeMois.js";
import { reglesRemboursementDepuis } from "../remboursement/parametres.js";
import type { Covenant, SureteExigee, TypeSurete } from "../types.js";
import { reglesCovenantsDepuis, reglesSuretesDepuis } from "./regles.js";
import { traiterGarantiesFinDeMois } from "./finDeMois.js";

// Fusion B + D : à la fin du mois, covenants vérifiés, puis sûretés appelées pour chaque prêt
// dont le terme est déchu. Partie double tout du long, compte bancaire jamais vidé sous zéro
// par le prêteur.

const PARAMS = chargerParametresV1();
const REGLES = {
  remboursement: reglesRemboursementDepuis(PARAMS),
  suretes: reglesSuretesDepuis(PARAMS),
  covenants: reglesCovenantsDepuis(PARAMS),
};
const MOIS: MoisJeu = moisJeu(120);

/**
 * Entreprise et grand livre cohérents : 100 000 € de capital, local acheté 80 000 €, matériel
 * 20 000 € (5 000 amortis), stocks 10 000 €, un prêt de 50 000 € encore dû ; trésorerie restante.
 */
function scenario(o: { suretes?: readonly SureteExigee[]; covenants?: readonly Covenant[]; tresorerie?: number } = {}) {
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
  e("pret", [["512", "debit", 5_000_000], ["164", "credit", 5_000_000]]);
  e("local", [["213", "debit", 8_000_000], ["512", "credit", 8_000_000]]);
  e("amort_local", [["681", "debit", 666_667], ["2813", "credit", 666_667]]);
  e("materiel", [["2154", "debit", 2_000_000], ["512", "credit", 2_000_000]]);
  e("amort_mat", [["681", "debit", 500_000], ["2815", "credit", 500_000]]);
  e("matiere", [["31", "debit", 600_000], ["512", "credit", 600_000]]);
  e("produits", [["35", "debit", 400_000], ["512", "credit", 400_000]]);
  // Il reste 4 000 000 au 512 ; on ramène la trésorerie au niveau voulu par une charge.
  const tresorerie = o.tresorerie ?? 100_000;
  e("charges", [["6228", "debit", 4_000_000 - tresorerie], ["512", "credit", 4_000_000 - tresorerie]]);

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
    objet: "equipement",
    capitalInitial: centimes(6_000_000),
    capitalRestant: centimes(5_000_000),
    tauxAnnuel: 0.06,
    dureeTotaleMois: 60,
    moisDebut: moisJeu(100),
    ...(o.suretes ? { suretes: o.suretes } : {}),
    ...(o.covenants ? { covenants: o.covenants } : {}),
  };
  const entreprise: Entreprise = {
    id: idEntreprise("ent-1"),
    nom: "Atelier test",
    gamme: "milieu",
    etape: 2,
    proprietaire: { type: "pnj" },
    statut: "active",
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

/** Déchéance par impayés (chantier B), puis fin de mois des garanties (chantier D). */
function decheanceEtAppel(s: ReturnType<typeof scenario>) {
  let gl = s.gl;
  const d = prononcerDecheance(
    s.pret,
    { mois: MOIS, tresorerie: s.entreprise.tresorerie, interets: centimes(25_000), motif: "impayes", numero: 20 },
    REGLES.remboursement,
  );
  for (const ec of d.ecritures) gl = enregistrer(gl, ec);
  const entreprise: Entreprise = {
    ...s.entreprise,
    tresorerie: centimes(d.tresorerieApres),
    prets: [d.pret],
  };
  const r = traiterGarantiesFinDeMois({
    entreprise,
    grandLivre: gl,
    pretsDechus: [d.dechu],
    mois: MOIS,
    tresorerie: d.tresorerieApres,
    mesures: null,
    regles: REGLES,
  });
  return { d, r };
}

function net512(ecritures: readonly EcritureComptable[]): number {
  return ecritures
    .flatMap((e) => e.lignes)
    .filter((l) => l.compte === "512")
    .reduce((t, l) => t + (l.sens === "debit" ? l.montant : -l.montant), 0);
}

describe("traiterGarantiesFinDeMois : appel des sûretés après une déchéance", () => {
  it("sans sûreté : le prêteur n'a pris que la trésorerie, le reste reste dû", () => {
    const { d, r } = decheanceEtAppel(scenario({ tresorerie: 100_000 }));
    expect(d.dechu.preleve).toBe(100_000);
    expect(r.appelsSuretes).toEqual([]);
    expect(r.pretsDechus[0]!.resteDuApresSuretes).toBe(d.dechu.resteDu);
    expect(r.entreprise.prets[0]!.capitalRestant).toBe(d.dechu.resteDu);
    expect(enEquilibre(r.grandLivre)).toBe(true);
    expect(soldeCompte(r.grandLivre, "512")).toBe(0);
    expect(soldeCompte(r.grandLivre, "164")).toBe(d.dechu.resteDu);
  });

  it("caution du dirigeant : elle paie sa part, la société lui doit cette somme (455)", () => {
    const { d, r } = decheanceEtAppel(scenario({ suretes: [surete("caution_dirigeant", 2_000_000)] }));
    expect(r.appelsSuretes).toHaveLength(1);
    expect(r.appelsSuretes[0]).toMatchObject({ pretId: "pret-1", mois: MOIS, type: "caution_dirigeant", montantImpute: 2_000_000 });
    expect(r.pretsDechus[0]!.resteDuApresSuretes).toBe(d.dechu.resteDu - 2_000_000);
    expect(soldeCompte(r.grandLivre, "455")).toBe(2_000_000);
    expect(soldeCompte(r.grandLivre, "164")).toBe(d.dechu.resteDu - 2_000_000);
    expect(enEquilibre(r.grandLivre)).toBe(true);
    expect(r.evenements.map((e) => e.type)).toEqual(["suretes_appelees"]);
  });

  it("gage des stocks : une partie du stock est vendue, le prix va au prêteur", () => {
    const { r } = decheanceEtAppel(scenario({ suretes: [surete("gage_stocks", 1_000_000)] }));
    const stock = (e: Entreprise) =>
      e.stocksMatiere.reduce((t, l) => t + l.valeurTotale, 0) + e.stocksFinis.reduce((t, l) => t + l.valeurTotale, 0);
    expect(stock(r.entreprise)).toBeLessThan(1_000_000);
    expect(r.appelsSuretes[0]!.montantImpute).toBeGreaterThan(0);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("hypothèque : le local vendu devient loué ; le changement est rendu pour la base", () => {
    const { r } = decheanceEtAppel(scenario({ suretes: [surete("hypotheque", 6_000_000)] }));
    expect(r.entreprise.ateliers[0]!.achat).toBeUndefined();
    expect(r.entreprise.ateliers[0]!.loyerMensuel).toBeGreaterThan(0);
    expect(r.changementsLocaux).toEqual([
      expect.objectContaining({
        atelierId: "local-1",
        devientLoue: expect.objectContaining({ loyerMensuel: r.entreprise.ateliers[0]!.loyerMensuel, moisSignature: MOIS }),
      }),
    ]);
    // Prix de vente > reste dû : tout est payé, l'excédent revient au compte.
    expect(r.pretsDechus[0]!.resteDuApresSuretes).toBe(0);
    expect(soldeCompte(r.grandLivre, "164")).toBe(0);
    expect(net512(r.ecritures)).toBeGreaterThan(0);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("gage du matériel : vendu puis reloué ; le loyer s'ajoute au local", () => {
    const { r } = decheanceEtAppel(scenario({ suretes: [surete("nantissement_materiel", 2_000_000)] }));
    expect(r.changementsLocaux).toHaveLength(1);
    expect(r.changementsLocaux[0]!.devientLoue).toBeNull();
    expect(r.changementsLocaux[0]!.loyerMaterielAjoute).toBeGreaterThan(0);
    expect(soldeCompte(r.grandLivre, "2154")).toBe(0);
    expect(enEquilibre(r.grandLivre)).toBe(true);
  });

  it("garantie publique : elle paie la banque, la dette de l'entreprise ne bouge pas", () => {
    const { d, r } = decheanceEtAppel(scenario({ suretes: [surete("garantie_publique", 3_000_000)] }));
    expect(r.appelsSuretes[0]).toMatchObject({ type: "garantie_publique", montantImpute: 0 });
    expect(r.appelsSuretes[0]!.montantRealise).toBeGreaterThan(0);
    expect(r.pretsDechus[0]!.resteDuApresSuretes).toBe(d.dechu.resteDu);
    expect(r.ecritures).toEqual([]);
  });
});

describe("traiterGarantiesFinDeMois : covenants", () => {
  const COVENANT: Covenant = { type: "tresorerie_min", seuil: 2_000_000 };
  const MESURES = { fondsPropres: 5_000_000, ebeAnnuel: 3_000_000 };

  it("respecté : constat « respecte », compteur à zéro, rien d'autre", () => {
    const s = scenario({ covenants: [COVENANT], tresorerie: 3_000_000 });
    const r = traiterGarantiesFinDeMois({
      entreprise: s.entreprise,
      grandLivre: s.gl,
      pretsDechus: [],
      mois: MOIS,
      tresorerie: s.entreprise.tresorerie,
      mesures: MESURES,
      regles: REGLES,
    });
    expect(r.constatsCovenants).toEqual([
      expect.objectContaining({ pretId: "pret-1", type: "tresorerie_min", statut: "respecte", manquementsConsecutifs: 0, consequence: "aucune" }),
    ]);
    expect(r.entreprise.prets[0]!.manquementsCovenants).toBe(0);
    expect(r.ecritures).toEqual([]);
  });

  it("sans mesures (données absentes) : aucun covenant vérifié", () => {
    const s = scenario({ covenants: [COVENANT], tresorerie: 100_000 });
    const r = traiterGarantiesFinDeMois({
      entreprise: s.entreprise,
      grandLivre: s.gl,
      pretsDechus: [],
      mois: MOIS,
      tresorerie: s.entreprise.tresorerie,
      mesures: null,
      regles: REGLES,
    });
    expect(r.constatsCovenants).toEqual([]);
    expect(r.entreprise.prets[0]!.manquementsCovenants).toBeUndefined();
  });

  it("manqué un mois : avertissement ; manqué le mois suivant : déchéance, puis sûretés appelées", () => {
    const s = scenario({ covenants: [COVENANT], suretes: [surete("caution_dirigeant", 1_000_000)], tresorerie: 100_000 });
    const m1 = traiterGarantiesFinDeMois({
      entreprise: s.entreprise,
      grandLivre: s.gl,
      pretsDechus: [],
      mois: MOIS,
      tresorerie: s.entreprise.tresorerie,
      mesures: MESURES,
      regles: REGLES,
    });
    expect(m1.constatsCovenants[0]).toMatchObject({ statut: "manque", consequence: "avertissement", manquementsConsecutifs: 1 });
    expect(m1.entreprise.prets[0]!.manquementsCovenants).toBe(1);
    expect(m1.evenements.map((e) => e.type)).toEqual(["covenant_avertissement"]);
    expect(m1.pretsDechus).toEqual([]);
    expect(m1.ecritures).toEqual([]);

    const m2 = traiterGarantiesFinDeMois({
      entreprise: m1.entreprise,
      grandLivre: m1.grandLivre,
      pretsDechus: [],
      mois: moisJeu(MOIS + 1),
      tresorerie: m1.tresorerie,
      mesures: MESURES,
      regles: REGLES,
    });
    expect(m2.constatsCovenants[0]).toMatchObject({ consequence: "exigible", manquementsConsecutifs: 2 });
    const dechu = m2.pretsDechus[0]!;
    expect(dechu).toMatchObject({ motif: "covenants", interets: 0, preleve: 100_000 });
    // Indemnité de déchéance sur le capital, ajoutée à la créance ; caution appelée ensuite.
    expect(dechu.totalExige).toBe(5_000_000 + Math.round(5_000_000 * REGLES.remboursement.incident.indemniteDecheanceTaux));
    expect(dechu.resteDuApresSuretes).toBe(dechu.resteDu - 1_000_000);
    expect(m2.entreprise.prets[0]!.dechuAuMois).toBe(MOIS + 1);
    expect(m2.entreprise.prets[0]!.capitalRestant).toBe(dechu.resteDuApresSuretes);
    expect(m2.evenements.map((e) => e.type)).toEqual(["decheance", "suretes_appelees"]);
    expect(m2.tresorerie).toBe(0);
    expect(enEquilibre(m2.grandLivre)).toBe(true);
    expect(soldeCompte(m2.grandLivre, "512")).toBe(0);
  });
});

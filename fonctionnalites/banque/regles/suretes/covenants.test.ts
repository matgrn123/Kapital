import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { enregistrer, planComptableV1, type GrandLivre } from "../../../../noyau/regles/comptabilite/index.js";
import { centimes, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import {
  mesuresCovenantsDepuisGrandLivre,
  suiteCovenants,
  verifierCovenant,
  verifierCovenants,
  type MesuresCovenants,
} from "./covenants.js";
import { reglesCovenantsDepuis } from "./regles.js";

const R = reglesCovenantsDepuis(chargerParametresV1());
const M: MesuresCovenants = { detteFinanciere: 3_000_000, ebeAnnuel: 1_000_000, fondsPropres: 2_000_000, tresorerie: 500_000 };

describe("verifierCovenant", () => {
  it("dette / EBE sous le seuil avec de la marge : respecté", () => {
    const c = verifierCovenant({ type: "dette_sur_ebe_max", seuil: 5 }, M, R);
    expect(c.valeur).toBe(3);
    expect(c.marge).toBeCloseTo(0.4, 6);
    expect(c.statut).toBe("respecte");
  });

  it("à moins de 15 % du seuil : à surveiller ; au-dessus : manquement", () => {
    expect(verifierCovenant({ type: "dette_sur_ebe_max", seuil: 3.4 }, M, R).statut).toBe("proche");
    expect(verifierCovenant({ type: "dette_sur_ebe_max", seuil: 3 }, M, R).statut).toBe("proche"); // pile au seuil
    expect(verifierCovenant({ type: "dette_sur_ebe_max", seuil: 2.5 }, M, R).statut).toBe("manque");
  });

  it("EBE ou fonds propres négatifs avec une dette : ratio infini, manquement", () => {
    const c = verifierCovenant({ type: "dette_sur_fonds_propres_max", seuil: 2 }, { ...M, fondsPropres: -1 }, R);
    expect(c.valeur).toBeNull();
    expect(c.statut).toBe("manque");
    expect(c.marge).toBe(-1);
  });

  it("sans dette, un ratio de dette est toujours respecté", () => {
    expect(verifierCovenant({ type: "dette_sur_ebe_max", seuil: 3 }, { ...M, detteFinanciere: 0, ebeAnnuel: -5 }, R).statut).toBe("respecte");
  });

  it("trésorerie minimale", () => {
    expect(verifierCovenant({ type: "tresorerie_min", seuil: 300_000 }, M, R).statut).toBe("respecte");
    expect(verifierCovenant({ type: "tresorerie_min", seuil: 450_000 }, M, R).statut).toBe("proche");
    const c = verifierCovenant({ type: "tresorerie_min", seuil: 600_000 }, M, R);
    expect(c.statut).toBe("manque");
    expect(c.valeur).toBe(500_000);
  });
});

describe("suiteCovenants", () => {
  const manque = verifierCovenants([{ type: "tresorerie_min", seuil: 600_000 }], M, R);
  const ok = verifierCovenants([{ type: "tresorerie_min", seuil: 100_000 }], M, R);

  it("premier manquement : avertissement ; deuxième mois consécutif : exigible", () => {
    const m1 = suiteCovenants(0, manque, R);
    expect(m1).toEqual({ manquementsConsecutifs: 1, consequence: "avertissement" });
    expect(suiteCovenants(m1.manquementsConsecutifs, manque, R)).toEqual({ manquementsConsecutifs: 2, consequence: "exigible" });
  });

  it("un mois respecté remet le compteur à zéro", () => {
    expect(suiteCovenants(1, ok, R)).toEqual({ manquementsConsecutifs: 0, consequence: "aucune" });
  });
});

describe("mesuresCovenantsDepuisGrandLivre", () => {
  it("mesure dette, fonds propres, trésorerie et EBE ramené à l'année", () => {
    let gl: GrandLivre = planComptableV1();
    const m0 = moisJeu(100);
    const e = (id: string, mois: number, l: Array<[string, "debit" | "credit", number]>) => {
      gl = enregistrer(gl, {
        id,
        mois: moisJeu(mois),
        libelle: id,
        lignes: l.map(([compte, sens, montant]) => ({ compte, sens, montant: centimes(montant) })),
      });
    };
    e("capital", m0, [["512", "debit", 1_000_000], ["101", "credit", 1_000_000]]);
    e("pret", m0, [["512", "debit", 2_000_000], ["164", "credit", 2_000_000]]);
    e("vente", m0, [["512", "debit", 600_000], ["707", "credit", 600_000]]);
    e("loyer", m0 + 1, [["613", "debit", 100_000], ["512", "credit", 100_000]]);
    e("interets", m0 + 1, [["661", "debit", 10_000], ["512", "credit", 10_000]]);
    e("amort", m0 + 1, [["681", "debit", 50_000], ["2815", "credit", 50_000]]);
    const m = mesuresCovenantsDepuisGrandLivre(gl, m0 + 1, R);
    expect(m.detteFinanciere).toBe(2_000_000);
    expect(m.tresorerie).toBe(3_490_000);
    expect(m.fondsPropres).toBe(1_000_000 + 600_000 - 100_000 - 10_000 - 50_000);
    // EBE sur 2 mois = 600 000 − 100 000 = 500 000, ramené à 12 mois = 3 000 000
    expect(m.ebeAnnuel).toBe(3_000_000);
  });
});

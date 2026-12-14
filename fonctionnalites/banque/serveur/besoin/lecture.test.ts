import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { reglesBesoinDepuis } from "@kapital/engine";
import type { LigneLedger } from "../../../autres/tableau-de-bord/serveur/indicateurs.js";
import { donneesBesoinDepuis, soldesBesoin } from "./lecture.js";

const R = reglesBesoinDepuis(chargerParametresV1());
const M = 24_330;

const l = (ecriture_id: string, mois_jeu: number, compte: string, sens: "debit" | "credit", montant_centimes: number): LigneLedger => ({
  ecriture_id,
  mois_jeu,
  libelle: ecriture_id,
  compte,
  sens,
  montant_centimes,
});

const LIGNES: LigneLedger[] = [
  l("achat", M - 1, "31", "debit", 50_000), l("achat", M - 1, "401", "credit", 50_000),
  l("paiement", M - 1, "401", "debit", 20_000), l("paiement", M - 1, "512", "credit", 20_000),
  l("vente", M - 1, "411", "debit", 70_000), l("vente", M - 1, "707", "credit", 70_000),
  l("prod", M - 1, "35", "debit", 10_000), l("prod", M - 1, "31", "credit", 10_000),
];

describe("soldesBesoin", () => {
  it("stocks, créances, fournisseurs depuis le grand livre", () => {
    expect(soldesBesoin(LIGNES)).toEqual({ stocks: 50_000, creances: 70_000, dettesFournisseurs: 30_000 });
  });
});

describe("donneesBesoinDepuis", () => {
  it("assemble les données du moteur, sans projet", () => {
    const d = donneesBesoinDepuis({ lignes: LIGNES, prets: [], tresorerie: 123_456, moisCourant: M }, R);
    expect(d).toMatchObject({ moisCourant: M, tresorerie: 123_456, stocks: 50_000, creances: 70_000, dettesFournisseurs: 30_000, projets: [], echeances: [] });
    expect(d.historique).toEqual([{ mois: M - 1, encaissements: 0, decaissements: 20_000, chiffreAffairesHt: 70_000 }]);
  });
});

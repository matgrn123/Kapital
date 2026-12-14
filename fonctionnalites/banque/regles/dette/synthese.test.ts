import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { debutDuMoisMs, finDuMoisMs } from "../../../../noyau/regles/moteur/temps.js";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier } from "../calculs.js";
import { reglesDetteDepuis, type ReglesDette } from "./parametres.js";
import { etatPretDette, type PretDette } from "./prets.js";
import {
  activiteAnnualiseeDette,
  agregatsComptablesDette,
  fractionEcouleeDuMoisDette,
  niveauRatioDette,
  periodeActiviteDette,
  syntheseDette,
} from "./synthese.js";

const NOV_2026 = 2026 * 12 + 10;
const regles: ReglesDette = reglesDetteDepuis(chargerParametresV1());

function pret(capital: number, duree = 12, payees = 0, id = "p"): PretDette {
  const ech = genererEcheancier(centimes(capital), 0.05, duree);
  return {
    id,
    objet: "equipement",
    statut: "actif",
    capitalInitial: centimes(capital),
    capitalRestant: payees === 0 ? centimes(capital) : ech[payees - 1]!.capitalRestantApres,
    tauxAnnuel: 0.05,
    dureeMois: duree,
    moisDebut: NOV_2026 - payees,
    echeances: ech.map((e) => ({
      numero: e.numero,
      mois: NOV_2026 - payees + e.numero,
      mensualite: e.montant,
      interets: e.interets,
      amortissement: e.amortissement,
      capitalRestantApres: e.capitalRestantApres,
      payee: e.numero <= payees,
    })),
  };
}

describe("paramètres dette_*", () => {
  it("sont présents, sourcés, datés du 9 décembre 2026 et cohérents", () => {
    const params = chargerParametresV1();
    const cles = Object.keys(params).filter((c) => c.startsWith("dette_"));
    expect(cles.length).toBeGreaterThanOrEqual(7);
    for (const c of cles) {
      expect(params[c]!.date).toBe("2026-12-09");
      expect(params[c]!.source.length).toBeGreaterThan(20);
    }
    expect(regles.detteSurFondsPropres.danger).toBeGreaterThan(regles.detteSurFondsPropres.surveiller);
    expect(regles.anneesRemboursement.danger).toBeGreaterThan(regles.anneesRemboursement.surveiller);
    expect(regles.partCaRemboursements.danger).toBeGreaterThan(regles.partCaRemboursements.surveiller);
  });

  it("refuse des seuils dans le désordre ou un paramètre manquant", () => {
    const params = chargerParametresV1();
    const inverse = {
      ...params,
      dette_ratio_fonds_propres_seuil_danger: { ...params["dette_ratio_fonds_propres_seuil_danger"]!, valeur: 0.5 },
    };
    expect(() => reglesDetteDepuis(inverse)).toThrow(/seuil dangereux/);
    const { dette_historique_min_mois: _, ...sans } = params;
    expect(() => reglesDetteDepuis(sans)).toThrow(/dette_historique_min_mois/);
  });
});

describe("niveauRatioDette", () => {
  const s = { surveiller: 1, danger: 2 };
  it("sain jusqu'au premier seuil compris, puis à surveiller, puis dangereux", () => {
    expect(niveauRatioDette(0, s)).toBe("sain");
    expect(niveauRatioDette(1, s)).toBe("sain");
    expect(niveauRatioDette(1.01, s)).toBe("surveiller");
    expect(niveauRatioDette(2, s)).toBe("surveiller");
    expect(niveauRatioDette(2.5, s)).toBe("dangereux");
  });
});

describe("agregatsComptablesDette", () => {
  const l = (compte: string, sens: "debit" | "credit", montant: number, mois = NOV_2026) => ({ compte, sens, montant, mois });
  const lignes = [
    l("512", "debit", 2_000_000, NOV_2026 - 14),
    l("101", "credit", 2_000_000, NOV_2026 - 14),
    // vieille vente, hors fenêtre
    l("411", "debit", 500_000, NOV_2026 - 13),
    l("707", "credit", 500_000, NOV_2026 - 13),
    // dans la fenêtre
    l("512", "debit", 1_000_000),
    l("707", "credit", 1_000_000),
    l("601", "debit", 300_000),
    l("512", "credit", 300_000),
    l("681", "debit", 50_000),
    l("2815", "credit", 50_000),
    l("661", "debit", 20_000),
    l("512", "credit", 20_000),
    l("695", "debit", 10_000),
    l("444", "credit", 10_000),
    l("7135", "credit", 40_000),
    l("35", "debit", 40_000),
  ];

  it("fonds propres = capital social + résultat cumulé depuis la création", () => {
    const a = agregatsComptablesDette(lignes, NOV_2026 - 11);
    expect(a.capitalSocial).toBe(2_000_000);
    // produits 500 000 + 1 000 000 + 40 000 ; charges 300 000 + 50 000 + 20 000 + 10 000
    expect(a.resultatCumule).toBe(1_160_000);
    expect(a.fondsPropres).toBe(3_160_000);
  });

  it("chiffre d'affaires et résultat d'exploitation sur la fenêtre, sans intérêts ni impôt", () => {
    const a = agregatsComptablesDette(lignes, NOV_2026 - 11);
    expect(a.chiffreAffaires).toBe(1_000_000);
    // 1 000 000 + 40 000 − 300 000 − 50 000
    expect(a.resultatExploitation).toBe(690_000);
    expect(a.premierMois).toBe(NOV_2026 - 14);
  });

  it("un avoir (707 au débit) diminue le chiffre d'affaires ; aucune ligne : tout à zéro", () => {
    const a = agregatsComptablesDette([l("707", "debit", 1_000), l("411", "credit", 1_000)], NOV_2026);
    expect(a.chiffreAffaires).toBe(-1_000);
    const vide = agregatsComptablesDette([], NOV_2026);
    expect(vide).toEqual({
      capitalSocial: 0,
      resultatCumule: 0,
      fondsPropres: 0,
      chiffreAffaires: 0,
      resultatExploitation: 0,
      premierMois: null,
    });
  });
});

describe("période d'activité", () => {
  it("fraction écoulée du mois : 0 au début, 1 à la fin, bornée", () => {
    const d = debutDuMoisMs(NOV_2026);
    const f = finDuMoisMs(NOV_2026);
    expect(fractionEcouleeDuMoisDette(NOV_2026, d)).toBe(0);
    expect(fractionEcouleeDuMoisDette(NOV_2026, (d + f) / 2)).toBeCloseTo(0.5, 10);
    expect(fractionEcouleeDuMoisDette(NOV_2026, f + 1_000)).toBe(1);
    expect(fractionEcouleeDuMoisDette(NOV_2026, d - 1_000)).toBe(0);
  });

  it("ancien compteur (mois hors calendrier) : mois compté entier", () => {
    expect(fractionEcouleeDuMoisDette(12, 0)).toBe(1);
  });

  it("entreprise créée ce mois-ci : seulement le temps écoulé depuis la création", () => {
    const d = debutDuMoisMs(NOV_2026);
    const f = finDuMoisMs(NOV_2026);
    const quart = d + (f - d) / 4;
    const moitie = d + (f - d) / 2;
    const p = periodeActiviteDette({ moisCreation: NOV_2026, instantCreationMs: quart, moisCourant: NOV_2026, instantMs: moitie });
    expect(p.debutFenetre).toBe(NOV_2026);
    expect(p.dureeMois).toBeCloseTo(0.25, 10);
  });

  it("entreprise ancienne : fenêtre de 12 mois au plus, mois en cours au prorata", () => {
    const d = debutDuMoisMs(NOV_2026);
    const f = finDuMoisMs(NOV_2026);
    const p = periodeActiviteDette({
      moisCreation: NOV_2026 - 30,
      instantCreationMs: debutDuMoisMs(NOV_2026 - 30),
      moisCourant: NOV_2026,
      instantMs: d + (f - d) / 2,
    });
    expect(p.debutFenetre).toBe(NOV_2026 - 11);
    expect(p.dureeMois).toBeCloseTo(11.5, 10);
  });

  it("création dans le futur (horloge décalée) : durée nulle", () => {
    const p = periodeActiviteDette({
      moisCreation: NOV_2026 + 1,
      instantCreationMs: debutDuMoisMs(NOV_2026 + 1),
      moisCourant: NOV_2026,
      instantMs: debutDuMoisMs(NOV_2026),
    });
    expect(p.dureeMois).toBe(0);
  });

  it("annualisation : ramène à 12 mois, en centimes entiers ; null sous l'historique minimal", () => {
    const a = activiteAnnualiseeDette({ chiffreAffaires: 100_001, resultatExploitation: -33_333, dureeMois: 0.5 }, regles);
    expect(a).toEqual({ chiffreAffaires: 2_400_024, resultatExploitation: -799_992 });
    expect(activiteAnnualiseeDette({ chiffreAffaires: 100, resultatExploitation: 10, dureeMois: 0.1 }, regles)).toBeNull();
    const an = activiteAnnualiseeDette({ chiffreAffaires: 1_000_003, resultatExploitation: 7, dureeMois: 7 }, regles)!;
    expect(Number.isInteger(an.chiffreAffaires)).toBe(true);
    expect(Number.isInteger(an.resultatExploitation)).toBe(true);
  });
});

describe("syntheseDette", () => {
  const activite = { chiffreAffaires: centimes(24_000_000), resultatExploitation: centimes(1_000_000) };

  it("aucun prêt : verdict « sans dette », ratios à zéro", () => {
    const s = syntheseDette({ etats: [], fondsPropres: centimes(-500), activiteAnnuelle: null, moisCourant: NOV_2026 }, regles);
    expect(s.verdict).toBe("sans_dette");
    expect(s.detteTotale).toBe(0);
    expect(s.ratios.detteSurFondsPropres).toMatchObject({ valeur: 0, niveau: "sain", motif: "sans_dette" });
    expect(s.ratios.anneesRemboursement).toMatchObject({ valeur: 0, niveau: "sain", motif: "sans_dette" });
    expect(s.ratios.partCaRemboursements).toMatchObject({ valeur: 0, niveau: "sain", motif: "sans_dette" });
    expect(s.ratiosEnCause).toEqual([]);
  });

  it("dette saine : trois ratios calculés et sains", () => {
    const e = etatPretDette(pret(1_200_000), NOV_2026 + 1);
    const s = syntheseDette({ etats: [e], fondsPropres: centimes(2_400_000), activiteAnnuelle: activite, moisCourant: NOV_2026 + 1 }, regles);
    expect(s.detteTotale).toBe(1_200_000);
    expect(s.nbPretsEnCours).toBe(1);
    expect(s.ratios.detteSurFondsPropres.valeur).toBeCloseTo(0.5, 10);
    expect(s.ratios.anneesRemboursement.valeur).toBeCloseTo(1.2, 10);
    // la 1re échéance tombe à la fin du mois en cours : les 12 sont dans les 12 prochains mois
    expect(s.capital12Mois).toBe(1_200_000);
    expect(s.remboursements12Mois).toBe(s.capital12Mois + s.interets12Mois);
    expect(s.ratios.partCaRemboursements.valeur).toBeCloseTo(s.remboursements12Mois / 24_000_000, 10);
    expect(s.verdict).toBe("sain");
  });

  it("le verdict est le pire des ratios, et nomme ceux qui en sont la cause", () => {
    const e = etatPretDette(pret(4_000_000, 60), NOV_2026);
    const s = syntheseDette(
      { etats: [e], fondsPropres: centimes(3_000_000), activiteAnnuelle: { ...activite, resultatExploitation: centimes(1_000_000) }, moisCourant: NOV_2026 },
      regles,
    );
    expect(s.ratios.detteSurFondsPropres.niveau).toBe("surveiller");
    expect(s.ratios.anneesRemboursement.niveau).toBe("surveiller");
    expect(s.ratios.partCaRemboursements.niveau).toBe("sain");
    expect(s.verdict).toBe("surveiller");
    expect(s.ratiosEnCause).toEqual(["detteSurFondsPropres", "anneesRemboursement"]);
  });

  it("fonds propres négatifs ou nuls avec une dette : dangereux, non calculable", () => {
    const e = etatPretDette(pret(1_200_000), NOV_2026);
    for (const fp of [0, -100]) {
      const s = syntheseDette({ etats: [e], fondsPropres: centimes(fp), activiteAnnuelle: activite, moisCourant: NOV_2026 }, regles);
      expect(s.ratios.detteSurFondsPropres).toMatchObject({ valeur: null, niveau: "dangereux", motif: "fonds_propres_negatifs" });
      expect(s.verdict).toBe("dangereux");
    }
  });

  it("résultat d'exploitation nul ou négatif : années de remboursement dangereuses", () => {
    const e = etatPretDette(pret(1_200_000), NOV_2026);
    const s = syntheseDette(
      { etats: [e], fondsPropres: centimes(5_000_000), activiteAnnuelle: { ...activite, resultatExploitation: centimes(-1) }, moisCourant: NOV_2026 },
      regles,
    );
    expect(s.ratios.anneesRemboursement).toMatchObject({ valeur: null, niveau: "dangereux", motif: "resultat_negatif" });
  });

  it("chiffre d'affaires nul avec des échéances : part du CA dangereuse", () => {
    const e = etatPretDette(pret(1_200_000), NOV_2026);
    const s = syntheseDette(
      { etats: [e], fondsPropres: centimes(5_000_000), activiteAnnuelle: { chiffreAffaires: centimes(0), resultatExploitation: centimes(0) }, moisCourant: NOV_2026 },
      regles,
    );
    expect(s.ratios.partCaRemboursements).toMatchObject({ valeur: null, niveau: "dangereux", motif: "chiffre_affaires_nul" });
  });

  it("historique trop court : ratios d'activité inconnus, hors verdict", () => {
    const e = etatPretDette(pret(1_200_000), NOV_2026);
    const s = syntheseDette({ etats: [e], fondsPropres: centimes(5_000_000), activiteAnnuelle: null, moisCourant: NOV_2026 }, regles);
    expect(s.ratios.anneesRemboursement).toMatchObject({ valeur: null, niveau: "inconnu", motif: "historique_insuffisant" });
    expect(s.ratios.partCaRemboursements.niveau).toBe("inconnu");
    expect(s.verdict).toBe("sain");
  });

  it("ne compte que les 12 prochains mois et inclut les échéances en retard", () => {
    const e = etatPretDette(pret(2_400_000, 24, 0), NOV_2026 + 3);
    // deux échéances en retard (mois NOV+1 et NOV+2), puis les mois NOV+3 à NOV+14
    const s = syntheseDette({ etats: [e], fondsPropres: centimes(9_000_000), activiteAnnuelle: activite, moisCourant: NOV_2026 + 3 }, regles);
    const attendu = e.echeances
      .filter((x) => x.mois! <= NOV_2026 + 3 + 11)
      .reduce((s2, x) => s2 + x.mensualite, 0);
    expect(s.remboursements12Mois).toBe(attendu);
  });

  it("un prêt soldé ne compte pas dans la dette ; un prêt en défaut, si", () => {
    const solde = { ...etatPretDette(pret(1_200_000, 12, 12, "s"), NOV_2026) };
    const defaut = etatPretDette({ ...pret(600_000, 12, 0, "d"), statut: "defaut" }, NOV_2026);
    const s = syntheseDette({ etats: [solde, defaut], fondsPropres: centimes(9_000_000), activiteAnnuelle: activite, moisCourant: NOV_2026 }, regles);
    expect(s.detteTotale).toBe(600_000);
    expect(s.nbPretsEnCours).toBe(1);
  });
});

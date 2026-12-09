import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { debutDuMoisMs, finDuMoisMs } from "../../../../noyau/regles/moteur/temps.js";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier } from "../calculs.js";
import { reglesDetteDepuis } from "./parametres.js";
import type { PretDette } from "./prets.js";
import { tableauDeBordDette } from "./tableau.js";

const NOV_2026 = 2026 * 12 + 10;
const regles = reglesDetteDepuis(chargerParametresV1());
const milieuNov = (debutDuMoisMs(NOV_2026) + finDuMoisMs(NOV_2026)) / 2;

function pret(id: string, capital: number, duree: number, moisDebut: number, statut: PretDette["statut"] = "actif"): PretDette {
  const ech = genererEcheancier(centimes(capital), 0.05, duree);
  return {
    id,
    objet: "tresorerie",
    statut,
    capitalInitial: centimes(capital),
    capitalRestant: statut === "solde" ? centimes(0) : centimes(capital),
    tauxAnnuel: 0.05,
    dureeMois: duree,
    moisDebut,
    echeances: ech.map((e) => ({
      numero: e.numero,
      mois: moisDebut + e.numero,
      mensualite: e.montant,
      interets: e.interets,
      amortissement: e.amortissement,
      capitalRestantApres: e.capitalRestantApres,
      payee: statut === "solde",
    })),
  };
}

const l = (compte: string, sens: "debit" | "credit", montant: number, mois: number) => ({ compte, sens, montant, mois });

describe("tableauDeBordDette", () => {
  it("entreprise sans prêt ni écriture : tableau vide, aucun plantage", () => {
    const t = tableauDeBordDette(
      { prets: [], lignes: [], instantCreationMs: milieuNov, moisCourant: NOV_2026, instantMs: milieuNov, nbMoisCalendrier: 12 },
      regles,
    );
    expect(t.synthese.verdict).toBe("sans_dette");
    expect(t.enCours).toEqual([]);
    expect(t.calendrier).toEqual([]);
    expect(t.activiteAnnuelle).toBeNull();
  });

  it("créée il y a quelques heures : ratios d'activité inconnus, dette / fonds propres calculée", () => {
    const t = tableauDeBordDette(
      {
        prets: [pret("a", 1_000_000, 12, NOV_2026)],
        lignes: [l("512", "debit", 2_000_000, NOV_2026), l("101", "credit", 2_000_000, NOV_2026)],
        instantCreationMs: milieuNov - 3_600_000,
        moisCourant: NOV_2026,
        instantMs: milieuNov,
        nbMoisCalendrier: 12,
      },
      regles,
    );
    expect(t.periode.dureeMois).toBeLessThan(0.01);
    expect(t.activiteAnnuelle).toBeNull();
    expect(t.synthese.ratios.detteSurFondsPropres.valeur).toBeCloseTo(0.5, 10);
    expect(t.synthese.ratios.anneesRemboursement.niveau).toBe("inconnu");
    expect(t.synthese.verdict).toBe("sain");
    expect(t.calendrier).toHaveLength(12);
  });

  it("trie les prêts en cours par capital restant et met les soldés à part", () => {
    const t = tableauDeBordDette(
      {
        prets: [pret("petit", 300_000, 6, NOV_2026), pret("gros", 900_000, 24, NOV_2026), pret("fini", 100_000, 3, NOV_2026 - 5, "solde")],
        lignes: [],
        instantCreationMs: debutDuMoisMs(NOV_2026 - 6),
        moisCourant: NOV_2026,
        instantMs: milieuNov,
        nbMoisCalendrier: 12,
      },
      regles,
    );
    expect(t.enCours.map((e) => e.pret.id)).toEqual(["gros", "petit"]);
    expect(t.soldes.map((e) => e.pret.id)).toEqual(["fini"]);
    expect(t.synthese.detteTotale).toBe(1_200_000);
    // fonds propres nuls (aucune écriture) avec une dette : dangereux
    expect(t.synthese.verdict).toBe("dangereux");
  });

  it("annualise l'activité d'une entreprise de 6 mois et demi", () => {
    const debut = NOV_2026 - 6;
    const t = tableauDeBordDette(
      {
        prets: [pret("a", 1_000_000, 36, NOV_2026)],
        lignes: [
          l("512", "debit", 5_000_000, debut),
          l("101", "credit", 5_000_000, debut),
          l("512", "debit", 6_500_000, NOV_2026 - 1),
          l("707", "credit", 6_500_000, NOV_2026 - 1),
          l("641", "debit", 3_250_000, NOV_2026),
          l("512", "credit", 3_250_000, NOV_2026),
        ],
        instantCreationMs: debutDuMoisMs(debut),
        moisCourant: NOV_2026,
        instantMs: milieuNov,
        nbMoisCalendrier: 12,
      },
      regles,
    );
    expect(t.periode.dureeMois).toBeCloseTo(6.5, 6);
    expect(t.activiteAnnuelle?.chiffreAffaires).toBe(12_000_000);
    expect(t.activiteAnnuelle?.resultatExploitation).toBe(6_000_000);
    expect(t.synthese.ratios.anneesRemboursement.valeur).toBeCloseTo(1_000_000 / 6_000_000, 10);
  });

  it("des écritures plus anciennes que la date de création font partir la fenêtre plus tôt", () => {
    const t = tableauDeBordDette(
      {
        prets: [],
        lignes: [l("707", "credit", 100, NOV_2026 - 3), l("411", "debit", 100, NOV_2026 - 3)],
        instantCreationMs: milieuNov,
        moisCourant: NOV_2026,
        instantMs: milieuNov,
        nbMoisCalendrier: 12,
      },
      regles,
    );
    expect(t.periode.debutFenetre).toBe(NOV_2026 - 3);
    expect(t.periode.dureeMois).toBeCloseTo(3.5, 6);
  });
});

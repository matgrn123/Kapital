import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { lettreDepuisScore, noteRisque, phraseNote, santeNote, type EntreesNote } from "./note.js";
import { reglesOffresDepuis } from "./regles.js";

const regles = reglesOffresDepuis(chargerParametresV1()).note;

const demarrage: EntreesNote = {
  dette: centimes(0),
  fondsPropres: centimes(2_000_000),
  chiffreAffaires12Mois: centimes(0),
  resultat12Mois: centimes(0),
  ancienneteMois: 0,
  moisDecouvertConsecutifs: 0,
};

describe("note de risque", () => {
  it("une société qui démarre sans dette ni ventes est en C, et sait ce qui pèse", () => {
    const n = noteRisque(demarrage, regles);
    // 55 + 20 (sans dette) − 10 (pas de CA) − 15 (création) = 50
    expect(n.score).toBe(50);
    expect(n.lettre).toBe("C");
    expect(n.facteurs).toHaveLength(5);
    // trié du plus pénalisant au plus favorable
    expect(n.facteurs[0]!.cle).toBe("anciennete");
    expect(n.facteurs[0]!.conseil).toBeTruthy();
    expect(n.facteurs[n.facteurs.length - 1]!.cle).toBe("endettement");
    expect(n.pointsPourLettreSuivante).toBe(15);
  });

  it("une entreprise installée, rentable, peu endettée est en A", () => {
    const n = noteRisque(
      {
        dette: centimes(1_000_000),
        fondsPropres: centimes(5_000_000),
        chiffreAffaires12Mois: centimes(20_000_000),
        resultat12Mois: centimes(2_000_000),
        ancienneteMois: 30,
        moisDecouvertConsecutifs: 0,
      },
      regles,
    );
    // 55 + 16 (dette 0,2 fois les FP) + 20 + 15 = 106 → 100
    expect(n.score).toBe(100);
    expect(n.lettre).toBe("A");
    expect(n.pointsPourLettreSuivante).toBeUndefined();
  });

  it("découverts et incidents dégradent la note, plafonnés", () => {
    const base = noteRisque(demarrage, regles).score;
    expect(noteRisque({ ...demarrage, moisDecouvertConsecutifs: 2 }, regles).score).toBe(base - 16);
    expect(noteRisque({ ...demarrage, moisDecouvertConsecutifs: 10 }, regles).score).toBe(base - 24);
    expect(noteRisque({ ...demarrage, incidentsPaiement: 1 }, regles).score).toBe(base - 12);
    expect(noteRisque({ ...demarrage, incidentsPaiement: 9 }, regles).score).toBe(Math.max(base - 36, 0));
    // les incidents sont facultatifs (chantier B) : absents = 0
    expect(noteRisque(demarrage, regles).facteurs.find((f) => f.cle === "incidents")!.effet).toBe(0);
  });

  it("l'endettement est neutre à 1 fois les fonds propres, pénalité pleine à 3 fois, et avec des fonds propres négatifs", () => {
    const eff = (e: Partial<EntreesNote>) =>
      noteRisque({ ...demarrage, ...e }, regles).facteurs.find((f) => f.cle === "endettement")!.effet;
    expect(eff({ dette: centimes(2_000_000) })).toBe(0);
    expect(eff({ dette: centimes(4_000_000) })).toBe(-10);
    expect(eff({ dette: centimes(6_000_000) })).toBe(-20);
    expect(eff({ dette: centimes(60_000_000) })).toBe(-20);
    expect(eff({ dette: centimes(100), fondsPropres: centimes(-1) })).toBe(-20);
  });

  it("une perte de 5 % du chiffre d'affaires retire 10 points", () => {
    const n = noteRisque({ ...demarrage, chiffreAffaires12Mois: centimes(1_000_000), resultat12Mois: centimes(-50_000) }, regles);
    const f = n.facteurs.find((x) => x.cle === "rentabilite")!;
    expect(f.effet).toBe(-10);
    expect(f.libelle).toMatch(/perte/);
  });

  it("le score reste entre 0 et 100 et la lettre suit les seuils", () => {
    const pire = noteRisque(
      { ...demarrage, dette: centimes(1), fondsPropres: centimes(-5), chiffreAffaires12Mois: centimes(100), resultat12Mois: centimes(-100), moisDecouvertConsecutifs: 5, incidentsPaiement: 5 },
      regles,
    );
    expect(pire.score).toBe(0);
    expect(pire.lettre).toBe("E");
    expect(lettreDepuisScore(80, regles)).toBe("A");
    expect(lettreDepuisScore(79, regles)).toBe("B");
    expect(lettreDepuisScore(35, regles)).toBe("D");
    expect(lettreDepuisScore(34, regles)).toBe("E");
  });

  it("chaque lettre a une santé avec un mot, et une phrase", () => {
    expect(santeNote("A")).toEqual({ ton: "bon", mot: "sain" });
    expect(santeNote("C")).toEqual({ ton: "alerte", mot: "à surveiller" });
    expect(santeNote("E")).toEqual({ ton: "critique", mot: "dangereux" });
    for (const l of ["A", "B", "C", "D", "E"] as const) expect(phraseNote(l).length).toBeGreaterThan(10);
  });
});

import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { lettreDepuisScore, noteRisque, phraseNote, santeNote, type EntreesNote } from "./note.js";
import { reglesOffresDepuis } from "./regles.js";

// Note de risque sur les quatre axes de la cotation Banque de France (rentabilité, capacité de
// remboursement, solvabilité, liquidité) + comportement, puis les verrous
// (decisions/E-note-financements.md).

const regles = reglesOffresDepuis(chargerParametresV1()).note;

/** Société qui démarre : 20 000 € de capital en banque, aucune vente, aucun mois clos. */
const demarrage: EntreesNote = {
  dette: centimes(0),
  fondsPropres: centimes(2_000_000),
  capitalSocial: centimes(2_000_000),
  tresorerie: centimes(2_000_000),
  chiffreAffaires12Mois: centimes(0),
  ebe12Mois: centimes(0),
  caf12Mois: centimes(0),
  chargesMensuelles: centimes(0),
  moisClos: 0,
  moisDecouvertConsecutifs: 0,
};

/** Société installée depuis 30 mois, rentable, peu endettée, 2 mois de charges d'avance. */
const installee: EntreesNote = {
  dette: centimes(1_000_000),
  fondsPropres: centimes(5_000_000),
  capitalSocial: centimes(2_000_000),
  tresorerie: centimes(3_000_000),
  chiffreAffaires12Mois: centimes(20_000_000),
  ebe12Mois: centimes(3_000_000),
  caf12Mois: centimes(2_500_000),
  chargesMensuelles: centimes(1_400_000),
  moisClos: 30,
  moisDecouvertConsecutifs: 0,
};

const effet = (e: Partial<EntreesNote>, cle: string, base: EntreesNote = installee) =>
  noteRisque({ ...base, ...e }, regles).facteurs.find((f) => f.cle === cle)!.effet;

describe("note de risque : les quatre axes", () => {
  it("une société qui démarre a un bon score mais une note provisoire C, et sait pourquoi", () => {
    const n = noteRisque(demarrage, regles);
    // 50 − 10 (pas de ventes) + 20 (aucune dette) + 15 (aucune dette) + 10 (trésorerie sans charges) = 85
    expect(n.score).toBe(85);
    expect(n.lettre).toBe("C");
    expect(n.provisoire).toBe(true);
    expect(n.verrous.map((v) => v.cle)).toEqual(["provisoire"]);
    expect(n.verrous[0]!.lettreMax).toBe("C");
    expect(n.verrous[0]!.conseil).toBeTruthy();
    // la lettre vient d'un verrou : pas de « encore n points »
    expect(n.pointsPourLettreSuivante).toBeUndefined();
    expect(n.facteurs.map((f) => f.cle).sort()).toEqual(
      ["capacite", "decouverts", "endettement", "incidents", "liquidite", "rentabilite"].sort(),
    );
  });

  it("une société installée, rentable, peu endettée est en A, sans verrou", () => {
    const n = noteRisque(installee, regles);
    // 50 + 15 (EBE 15 %) + 20 (dette = 0,4 an de CAF) + 12 (dette = 0,2 fois les FP) + 6 (2,1 mois) = 103 → 100
    expect(n.score).toBe(100);
    expect(n.lettre).toBe("A");
    expect(n.provisoire).toBe(false);
    expect(n.verrous).toEqual([]);
    expect(n.pointsPourLettreSuivante).toBeUndefined();
  });

  it("rentabilité : l'EBE sur le chiffre d'affaires, pleine à 15 %, −10 sans ventes", () => {
    expect(effet({ ebe12Mois: centimes(1_500_000) }, "rentabilite")).toBe(8); // 7,5 %
    expect(effet({ ebe12Mois: centimes(-1_000_000) }, "rentabilite")).toBe(-5); // −5 %
    expect(effet({ ebe12Mois: centimes(-6_000_000) }, "rentabilite")).toBe(-15);
    expect(effet({ chiffreAffaires12Mois: centimes(0) }, "rentabilite")).toBe(-10);
  });

  it("capacité de remboursement : dette en années de CAF, +20 sous 2 ans, 0 à 4 ans, −20 à 7 ans et au-delà", () => {
    expect(effet({ dette: centimes(0) }, "capacite")).toBe(20);
    expect(effet({ dette: centimes(5_000_000) }, "capacite")).toBe(20); // 2 ans
    expect(effet({ dette: centimes(7_500_000) }, "capacite")).toBe(10); // 3 ans
    expect(effet({ dette: centimes(10_000_000) }, "capacite")).toBe(0); // 4 ans
    expect(effet({ dette: centimes(13_750_000) }, "capacite")).toBe(-10); // 5,5 ans
    expect(effet({ dette: centimes(50_000_000) }, "capacite")).toBe(-20);
    expect(effet({ caf12Mois: centimes(-1) }, "capacite")).toBe(-20);
    const f = noteRisque({ ...installee, caf12Mois: centimes(0) }, regles).facteurs.find((x) => x.cle === "capacite")!;
    expect(f.effet).toBe(-20);
    expect(f.conseil).toBeTruthy();
  });

  it("solvabilité : dette sur fonds propres, neutre à 1 fois, −15 à 3 fois ou avec des fonds propres négatifs", () => {
    expect(effet({ dette: centimes(5_000_000) }, "endettement")).toBe(0);
    expect(effet({ dette: centimes(10_000_000) }, "endettement")).toBe(-7); // 2 fois : −7,5 arrondi
    expect(effet({ dette: centimes(15_000_000) }, "endettement")).toBe(-15);
    expect(effet({ fondsPropres: centimes(-1) }, "endettement")).toBe(-15);
    expect(effet({ dette: centimes(0) }, "endettement")).toBe(15);
  });

  it("liquidité : trésorerie en mois de charges, −10 à zéro, 0 à 1 mois, +10 à 3 mois", () => {
    expect(effet({ tresorerie: centimes(0) }, "liquidite")).toBe(-10);
    expect(effet({ tresorerie: centimes(-500_000) }, "liquidite")).toBe(-10);
    expect(effet({ tresorerie: centimes(700_000) }, "liquidite")).toBe(-5); // 0,5 mois
    expect(effet({ tresorerie: centimes(1_400_000) }, "liquidite")).toBe(0);
    expect(effet({ tresorerie: centimes(2_800_000) }, "liquidite")).toBe(5);
    expect(effet({ tresorerie: centimes(9_000_000) }, "liquidite")).toBe(10);
  });

  it("découverts et impayés retirent des points, plafonnés", () => {
    expect(effet({ moisDecouvertConsecutifs: 2 }, "decouverts")).toBe(-16);
    expect(effet({ moisDecouvertConsecutifs: 10 }, "decouverts")).toBe(-24);
    expect(effet({ incidentsPaiement: 1 }, "incidents")).toBe(-12);
    expect(effet({ incidentsPaiement: 9 }, "incidents")).toBe(-36);
    expect(effet({}, "incidents")).toBe(0);
  });
});

describe("note de risque : les verrous", () => {
  const lettre = (e: Partial<EntreesNote>) => noteRisque({ ...installee, ...e }, regles).lettre;
  const cles = (e: Partial<EntreesNote>) => noteRisque({ ...installee, ...e }, regles).verrous.map((v) => v.cle);

  it("moins de 6 mois clos : C au mieux ; moins de 12 : B au mieux", () => {
    expect(lettre({ moisClos: 5 })).toBe("C");
    expect(lettre({ moisClos: 6 })).toBe("B");
    expect(lettre({ moisClos: 11 })).toBe("B");
    expect(lettre({ moisClos: 12 })).toBe("A");
    expect(noteRisque({ ...installee, moisClos: 8 }, regles).provisoire).toBe(false);
  });

  it("fonds propres sous la moitié du capital : C au mieux ; négatifs : D au mieux", () => {
    expect(lettre({ fondsPropres: centimes(900_000), dette: centimes(0) })).toBe("C");
    expect(cles({ fondsPropres: centimes(900_000), dette: centimes(0) })).toEqual(["demi_capital"]);
    expect(lettre({ fondsPropres: centimes(-100), dette: centimes(0) })).toBe("D");
    expect(cles({ fondsPropres: centimes(-100), dette: centimes(0) })).toContain("fonds_propres_negatifs");
  });

  it("CAF négative sur les mois clos : D au mieux", () => {
    expect(lettre({ caf12Mois: centimes(-100), dette: centimes(0) })).toBe("D");
  });

  it("un impayé en cours : D au mieux ; deux : E", () => {
    expect(lettre({ incidentsPaiement: 1 })).toBe("D");
    expect(lettre({ incidentsPaiement: 2 })).toBe("E");
  });

  it("le plus sévère des verrous l'emporte, et le score ne remonte jamais une lettre", () => {
    const n = noteRisque({ ...installee, moisClos: 3, incidentsPaiement: 2 }, regles);
    expect(n.lettre).toBe("E");
    expect(n.verrous.map((v) => v.cle)).toEqual(expect.arrayContaining(["provisoire", "incidents_multiples"]));
    // un score faible donne sa propre lettre même sans verrou
    const faible = noteRisque(
      { ...installee, dette: centimes(50_000_000), tresorerie: centimes(0), ebe12Mois: centimes(-6_000_000), caf12Mois: centimes(100) },
      regles,
    );
    expect(faible.verrous).toEqual([]);
    expect(faible.lettre).toBe("E");
    expect(faible.pointsPourLettreSuivante).toBeGreaterThan(0);
  });

  it("le score reste entre 0 et 100 et la lettre suit les seuils", () => {
    const pire = noteRisque(
      { ...demarrage, dette: centimes(1), fondsPropres: centimes(-5), chiffreAffaires12Mois: centimes(100), ebe12Mois: centimes(-100), caf12Mois: centimes(-100), tresorerie: centimes(-1), moisDecouvertConsecutifs: 5, incidentsPaiement: 5 },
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

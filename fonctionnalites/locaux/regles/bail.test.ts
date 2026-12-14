import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { enEquilibre, enregistrer, planComptableV1, soldeCompte } from "../../../noyau/regles/comptabilite/index.js";
import { centimes, moisJeu } from "../../../noyau/regles/types/primitifs.js";
import { ecrituresSignatureBail } from "./entree.js";
import {
  ErreurBail,
  bailTermineAu,
  cautionBancaire,
  depotDeGarantie,
  donnerConge,
  ecritureRestitutionDepot,
  ecritureSignatureBail,
  ecrituresMensuellesBail,
  nouveauBail,
  parametresBailDepuis,
} from "./bail.js";

const PARAMS = chargerParametresV1();
const PETIT = chargerBatimentsV1().find((b) => b.id === "petit_atelier")!;

describe("paramètres du bail", () => {
  it("lit le dépôt (en mois de loyer) et le préavis dans les paramètres sourcés", () => {
    const p = parametresBailDepuis(PARAMS);
    // Bail commercial : dépôt de 3 mois (L145-40), caution bancaire de 6 mois (fiches de la carte vierge).
    expect(p.depotMoisDeLoyer).toBe(3);
    expect(p.cautionMoisDeLoyer).toBe(6);
    expect(p.amortissementAmenagementMois).toBe(120);
    // Horloge réelle (T3) : préavis d'un mois, sortie à la fin du mois qui suit le congé.
    expect(p.preavisMois).toBe(1);
    expect(p.machinesALaSignature).toBe(2);
  });

  it("le petit atelier (100 m², fiche de la carte vierge) : loyer 900 €, dépôt 2 700 €, caution 5 400 €, charges 150 €", () => {
    const p = parametresBailDepuis(PARAMS);
    expect(PETIT.loyer_mensuel_centimes).toBe(90_000);
    expect(depotDeGarantie(centimes(PETIT.loyer_mensuel_centimes), p)).toBe(270_000);
    expect(cautionBancaire(centimes(PETIT.loyer_mensuel_centimes), p)).toBe(540_000);
    expect(PETIT.charges_mensuelles_centimes).toBe(15_000);
  });
});

describe("signature du bail", () => {
  it("verse le dépôt : 275 au débit, banque au crédit, écriture équilibrée", () => {
    const bail = nouveauBail({
      loyerMensuel: centimes(250_000),
      chargesMensuelles: centimes(105_000),
      moisSignature: moisJeu(3),
      params: PARAMS,
    });
    // dépôt de 3 mois, caution de 6 mois, sans aménagement tant qu'on n'en demande pas
    expect(bail.depotGarantie).toBe(750_000);
    expect(bail.cautionBancaire).toBe(1_500_000);
    expect(bail.amenagement).toBe(0);
    const ec = ecritureSignatureBail("ent_1", moisJeu(3), bail);
    expect(ec.lignes).toEqual([
      { compte: "275", sens: "debit", montant: 750_000 },
      { compte: "512", sens: "credit", montant: 750_000 },
    ]);
    const gl = enregistrer(planComptableV1(), ec);
    expect(soldeCompte(gl, "275")).toBe(750_000);
    expect(soldeCompte(gl, "512")).toBe(-750_000);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("l'aménagement demandé est gardé dans le bail", () => {
    const bail = nouveauBail({
      loyerMensuel: centimes(90_000),
      chargesMensuelles: centimes(15_000),
      moisSignature: moisJeu(3),
      amenagement: centimes(400_000),
      params: PARAMS,
    });
    expect(bail).toMatchObject({ depotGarantie: 270_000, cautionBancaire: 540_000, amenagement: 400_000 });
  });
});

describe("loyer et charges de fin de mois", () => {
  it("passe le loyer en 613 et les charges en 614, payés par la banque", () => {
    const ecs = ecrituresMensuellesBail("ent_1", moisJeu(4), centimes(250_000), centimes(105_000));
    expect(ecs.map((e) => e.lignes[0])).toEqual([
      { compte: "613", sens: "debit", montant: 250_000 },
      { compte: "614", sens: "debit", montant: 105_000 },
    ]);
    let gl = planComptableV1();
    for (const e of ecs) gl = enregistrer(gl, e);
    expect(soldeCompte(gl, "512")).toBe(-355_000);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("sans charges, aucune écriture de charges (un montant nul est refusé par le grand livre)", () => {
    const ecs = ecrituresMensuellesBail("ent_1", moisJeu(4), centimes(100_000), centimes(0));
    expect(ecs).toHaveLength(1);
  });
});

describe("congé et fin de bail", () => {
  const bail = nouveauBail({
    loyerMensuel: centimes(250_000),
    chargesMensuelles: centimes(105_000),
    moisSignature: moisJeu(1),
    params: PARAMS,
  });

  it("le congé donné en novembre 2026 avec 1 mois de préavis rend le local fin décembre 2026", () => {
    const novembre = moisJeu(2026 * 12 + 10);
    const apres = donnerConge(bail, novembre, parametresBailDepuis(PARAMS).preavisMois);
    // Dernier mois du bail : décembre (dernier loyer payé et dépôt rendu à sa clôture).
    expect(apres.moisFin).toBe(novembre + 1);
    expect(bailTermineAu(apres, novembre)).toBe(false);
    expect(bailTermineAu(apres, moisJeu(novembre + 1))).toBe(true);
  });

  it("un préavis plus long (paramètre) recule d'autant la fin du bail", () => {
    const apres = donnerConge(bail, moisJeu(10), 6);
    expect(apres.moisFin).toBe(16);
  });

  it("un bail sans congé ne se termine jamais", () => {
    expect(bailTermineAu(bail, moisJeu(500))).toBe(false);
  });

  it("refuse un second congé", () => {
    const apres = donnerConge(bail, moisJeu(10), 6);
    expect(() => donnerConge(apres, moisJeu(11), 6)).toThrow(ErreurBail);
  });

  it("restitue le dépôt : banque au débit, 275 au crédit, et le compte 275 revient à zéro", () => {
    let gl = planComptableV1();
    gl = enregistrer(gl, ecritureSignatureBail("ent_1", moisJeu(1), { ...bail, cautionBancaire: centimes(0) }));
    const rest = ecritureRestitutionDepot("ent_1", moisJeu(16), { ...bail, cautionBancaire: centimes(0) });
    expect(rest?.lignes).toEqual([
      { compte: "512", sens: "debit", montant: 750_000 },
      { compte: "275", sens: "credit", montant: 750_000 },
    ]);
    gl = enregistrer(gl, rest!);
    expect(soldeCompte(gl, "275")).toBe(0);
    expect(soldeCompte(gl, "512")).toBe(0);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("restitue aussi la caution bancaire : dépôt et caution reviennent en banque, 275 revient à zéro", () => {
    let gl = planComptableV1();
    for (const e of ecrituresSignatureBail("ent_1", moisJeu(1), bail)) gl = enregistrer(gl, e);
    expect(soldeCompte(gl, "275")).toBe(750_000 + 1_500_000);
    const rest = ecritureRestitutionDepot("ent_1", moisJeu(16), bail)!;
    expect(rest.lignes).toEqual([
      { compte: "512", sens: "debit", montant: 2_250_000 },
      { compte: "275", sens: "credit", montant: 2_250_000 },
    ]);
    gl = enregistrer(gl, rest);
    expect(soldeCompte(gl, "275")).toBe(0);
    expect(soldeCompte(gl, "512")).toBe(0);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("sans dépôt (ancien atelier), rien à restituer", () => {
    expect(
      ecritureRestitutionDepot("ent_1", moisJeu(2), { ...bail, depotGarantie: centimes(0), cautionBancaire: centimes(0) }),
    ).toBeNull();
  });
});

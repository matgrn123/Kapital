import { beforeEach, describe, expect, it, vi } from "vitest";
import { chargerParametresV1, chargerPreteursV1 } from "@kapital/content";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { reglesPretDepuis } from "../capacite.js";
import type { ContexteSuretes, NoteRisque, SureteExigee } from "../types.js";
import { ecrituresSignature } from "./ecriture.js";
import { chancesNegociation, leviersPossibles, negocier } from "./negociation.js";
import {
  meilleureOffre,
  montantMaximalPreteur,
  reponsePreteur,
  reponsesPreteurs,
  verifierDemandeOffre,
  type DemandeOffre,
  type OffreDetaillee,
  type SituationEmprunteur,
} from "./offres.js";
import { reglesOffresDepuis, type Preteur } from "./regles.js";
import { relationBancaire } from "./relation.js";

// Les sûretés viennent du chantier D : on remplace sa fonction pour tester leur effet sur l'offre.
const exigences = vi.hoisted(() => ({
  suretes: [] as SureteExigee[],
  dernierContexte: null as unknown,
}));
vi.mock("../suretes/exigences.js", () => ({
  exigencesPourOffre: (c: ContexteSuretes) => {
    exigences.dernierContexte = c;
    return { suretes: exigences.suretes, covenants: [] };
  },
}));

const params = chargerParametresV1();
const reglesPret = reglesPretDepuis(params);
const regles = reglesOffresDepuis(params);
const preteurs = chargerPreteursV1();
const preteur = (id: string): Preteur => preteurs.find((p) => p.id === id)!;
const ctx = { estrAnnuel: 0.02, reglesPret, regles };

const note = (lettre: NoteRisque["lettre"]): NoteRisque => ({
  lettre,
  score: { A: 90, B: 70, C: 55, D: 40, E: 10 }[lettre],
  facteurs: [{ libelle: "Entreprise jeune (2 mois d'activité)", effet: -13, conseil: "Le temps joue pour toi." } as never],
});

const situation = (s: Partial<SituationEmprunteur> = {}): SituationEmprunteur => ({
  tresorerie: centimes(3_000_000),
  detteEnCours: centimes(0),
  note: note("C"),
  valeurStocks: centimes(0),
  valeurMateriel: centimes(0),
  valeurLocauxPossedes: centimes(0),
  ...s,
});

const demande: DemandeOffre = { objet: "equipement", montant: centimes(2_000_000), dureeMois: 36, mode: "amortissable" };

const offreDe = (r: ReturnType<typeof reponsePreteur>): OffreDetaillee => {
  if (r.statut !== "offre") throw new Error(`refus inattendu : ${r.refus.message}`);
  return r.offre;
};

beforeEach(() => {
  exigences.suretes = [];
  exigences.dernierContexte = null;
});

describe("demande commune", () => {
  it("vérifie objet, mode, montant et durée de l'objet (AE-4)", () => {
    expect(verifierDemandeOffre(demande, reglesPret)).toEqual({ ok: true });
    expect(verifierDemandeOffre({ ...demande, objet: "voiture" }, reglesPret)).toMatchObject({ code: "objet_invalide" });
    expect(verifierDemandeOffre({ ...demande, mode: "bullet" }, reglesPret)).toMatchObject({ code: "mode_invalide" });
    expect(verifierDemandeOffre({ ...demande, montant: 10.5 }, reglesPret)).toMatchObject({ code: "montant_invalide" });
    expect(verifierDemandeOffre({ ...demande, montant: 0 }, reglesPret)).toMatchObject({ code: "montant_invalide" });
    expect(verifierDemandeOffre({ ...demande, dureeMois: 6 }, reglesPret)).toMatchObject({ code: "duree_hors_bornes" });
  });
});

describe("offre d'un prêteur", () => {
  it("détaille le taux : €STR + marge de l'objet + prime de note + ajustement − remise de l'objet préféré", () => {
    const o = offreDe(reponsePreteur(demande, situation(), preteur("banque_ateliers"), ctx));
    const d = o.detailTaux;
    expect(d.estr).toBe(0.02);
    expect(d.margeObjet).toBe(reglesPret.parObjet.equipement.margeSurEstr);
    expect(d.primeNote).toBe(regles.note.primes.C);
    expect(d.remiseObjetPrefere).toBe(0.003);
    expect(o.tauxAnnuel).toBeCloseTo(0.02 + 0.025 + 0.006 + 0.002 - 0.003, 6);
    expect(o.mensualite).toBe(o.echeancier[0]!.montant);
    expect(o.echeancier).toHaveLength(36);
  });

  it("coût total = intérêts + frais + sûretés ; TEG au-dessus du taux à cause des frais", () => {
    const o = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx));
    expect(o.fraisDossier).toBe(50_000); // 2 % de 20 000 € = 400 €, sous le minimum de 500 €
    expect(o.coutTotalCredit).toBe(o.interets + o.fraisDossier + o.coutSuretes);
    expect(o.montantRecu).toBe(2_000_000 - 50_000);
    expect(o.teg).toBeGreaterThan(o.tauxAnnuel);
    for (const v of [o.mensualite, o.coutTotalCredit, o.interets, o.totalRembourse]) expect(Number.isInteger(v)).toBe(true);
  });

  it("le taux ne descend jamais sous le plancher du prêteur", () => {
    const o = offreDe(reponsePreteur(demande, situation({ note: note("A") }), preteur("banque_faubourg"), { ...ctx, estrAnnuel: 0 }, {
      negociation: { levier: "taux", reussi: true },
      suretesChoisies: [],
    }));
    expect(o.tauxAnnuel).toBeGreaterThanOrEqual(o.detailTaux.plancher);
    const r2 = reponsePreteur(demande, situation({ note: note("A") }), preteur("banque_faubourg"), { ...ctx, estrAnnuel: -0.01 });
    expect(offreDe(r2).detailTaux.estr).toBe(0); // €STR négatif ramené à 0
  });

  it("frais de dossier bornés à la part maximale du montant", () => {
    const petit: DemandeOffre = { ...demande, objet: "tresorerie", montant: centimes(200_000), dureeMois: 12 };
    const o = offreDe(reponsePreteur(petit, situation({ note: note("E") }), preteur("fonds_audace"), ctx));
    expect(o.fraisDossier).toBe(20_000); // minimum de 800 € ramené à 10 % de 2 000 €
  });

  it("in fine : mensualités d'intérêts, dernière échéance avec le capital, taux majoré", () => {
    const d: DemandeOffre = { ...demande, mode: "in_fine" };
    const o = offreDe(reponsePreteur(d, situation(), preteur("fonds_meridien"), ctx));
    const a = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx));
    expect(o.tauxAnnuel).toBeCloseTo(a.tauxAnnuel + regles.majorationInFine, 6);
    expect(o.mensualite).toBeLessThan(a.mensualite);
    expect(o.derniereEcheance).toBeGreaterThan(2_000_000);
    expect(o.coutTotalCredit).toBeGreaterThan(a.coutTotalCredit);
  });

  it("passe le bon contexte au chantier D, applique la baisse des sûretés facultatives choisies et leur coût", () => {
    exigences.suretes = [
      { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(1_000_000), cout: centimes(0) },
      { type: "garantie_publique", obligatoire: false, baisseTaux: 0.004, montantCouvert: centimes(1_000_000), cout: centimes(15_000) },
    ];
    const s = situation({ valeurMateriel: centimes(123) });
    const sans = offreDe(reponsePreteur(demande, s, preteur("credit_vallee"), ctx));
    expect(exigences.dernierContexte).toMatchObject({ profil: "banque", objet: "equipement", montant: 2_000_000, valeurMateriel: 123 });
    const avec = offreDe(reponsePreteur(demande, s, preteur("credit_vallee"), ctx, { suretesChoisies: ["garantie_publique"] }));
    expect(avec.tauxAnnuel).toBeCloseTo(sans.tauxAnnuel - 0.004, 6);
    expect(avec.coutSuretes).toBe(15_000);
    expect(avec.suretesChoisies).toEqual(["garantie_publique"]);
    // choisir une sûreté obligatoire ou inconnue ne baisse rien
    const autre = offreDe(reponsePreteur(demande, s, preteur("credit_vallee"), ctx, { suretesChoisies: ["caution_dirigeant", "hypotheque"] }));
    expect(autre.tauxAnnuel).toBe(sans.tauxAnnuel);
  });

  it("négocier les garanties rend facultative la caution du dirigeant", () => {
    exigences.suretes = [
      { type: "gage_stocks", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(1), cout: centimes(0) },
      { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(1), cout: centimes(0) },
    ];
    const o = offreDe(reponsePreteur(demande, situation(), preteur("credit_vallee"), ctx, { negociation: { levier: "suretes", reussi: true } }));
    expect(o.suretes.find((x) => x.type === "caution_dirigeant")!.obligatoire).toBe(false);
    expect(o.suretes.find((x) => x.type === "gage_stocks")!.obligatoire).toBe(true);
  });

  it("la fidélité baisse le taux (le double au Crédit de la Vallée), les incidents l'augmentent", () => {
    const historiques = [{ preteurId: "credit_vallee", prets: 1, echeancesPayees: 5 }];
    const base = offreDe(reponsePreteur(demande, situation(), preteur("credit_vallee"), ctx));
    const fidele = offreDe(reponsePreteur(demande, situation({ historiques }), preteur("credit_vallee"), ctx));
    expect(fidele.tauxAnnuel).toBeCloseTo(base.tauxAnnuel - 5 * 0.0002 * 2, 6);
    const mauvais = offreDe(
      reponsePreteur(demande, situation({ historiques: [{ preteurId: "credit_vallee", prets: 1, echeancesPayees: 5, incidents: 1 }] }), preteur("credit_vallee"), ctx),
    );
    expect(mauvais.relation.niveau).toBe("degradee");
    expect(mauvais.tauxAnnuel).toBeGreaterThan(fidele.tauxAnnuel);
  });
});

describe("refus motivés", () => {
  it("note insuffisante, avec le facteur qui pèse le plus", () => {
    const r = reponsePreteur(demande, situation(), preteur("banque_faubourg"), ctx);
    expect(r.statut).toBe("refus");
    if (r.statut === "refus") {
      expect(r.refus.code).toBe("note_insuffisante");
      expect(r.refus.message).toMatch(/note est C/);
      expect(r.refus.conseil).toMatch(/Le temps joue pour toi/);
    }
  });

  it("le Crédit de la Vallée accepte D pour l'immobilier, pas pour l'équipement", () => {
    const immo: DemandeOffre = { objet: "immobilier", montant: centimes(2_000_000), dureeMois: 120, mode: "amortissable" };
    expect(reponsePreteur(immo, situation({ note: note("D") }), preteur("credit_vallee"), ctx).statut).toBe("offre");
    expect(reponsePreteur(demande, situation({ note: note("D") }), preteur("credit_vallee"), ctx).statut).toBe("refus");
  });

  it("objet non financé, in fine non proposé, durée trop longue", () => {
    const immo: DemandeOffre = { objet: "immobilier", montant: centimes(2_000_000), dureeMois: 120, mode: "amortissable" };
    expect(reponsePreteur(immo, situation(), preteur("banque_ateliers"), ctx)).toMatchObject({ refus: { code: "objet_non_finance" } });
    expect(reponsePreteur({ ...demande, mode: "in_fine" }, situation(), preteur("banque_ateliers"), ctx)).toMatchObject({
      refus: { code: "in_fine_non_propose" },
    });
    expect(reponsePreteur({ ...demande, dureeMois: 84 }, situation({ note: note("E") }), preteur("fonds_audace"), ctx)).toMatchObject({
      refus: { code: "duree_trop_longue", dureeMaxMois: 60 },
    });
  });

  it("montant trop élevé et endettement excessif proposent le montant maximal", () => {
    const gros: DemandeOffre = { ...demande, montant: centimes(9_000_000) };
    const r = reponsePreteur(gros, situation({ tresorerie: centimes(100_000_000) }), preteur("banque_ateliers"), ctx);
    expect(r).toMatchObject({ refus: { code: "montant_trop_eleve", montantMaximal: 8_000_000 } });
    // trésorerie 3 000 € : plafond banque 5 × 3 000 = 15 000 € ; fonds Méridien 1,5 fois plus
    const s = situation({ tresorerie: centimes(300_000) });
    const banque = reponsePreteur(demande, s, preteur("banque_ateliers"), ctx);
    expect(banque).toMatchObject({ refus: { code: "endettement_excessif", montantMaximal: 1_500_000 } });
    expect(montantMaximalPreteur(s, "equipement", preteur("fonds_meridien"), reglesPret)).toBe(2_250_000);
    expect(reponsePreteur(demande, s, preteur("fonds_meridien"), ctx).statut).toBe("offre");
  });
});

describe("comparaison", () => {
  it("cinq réponses, la meilleure offre a le coût total le plus bas", () => {
    const reps = reponsesPreteurs(demande, situation(), preteurs, ctx);
    expect(reps).toHaveLength(5);
    const meilleure = meilleureOffre(reps)!;
    const offres = reps.flatMap((r) => (r.statut === "offre" ? [r.offre] : []));
    expect(offres.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...offres.map((o) => o.coutTotalCredit))).toBe(meilleure.coutTotalCredit);
    // un fonds coûte plus cher qu'une banque pour le même dossier
    const fonds = offres.find((o) => o.preteurId === "fonds_meridien")!;
    expect(fonds.tauxAnnuel).toBeGreaterThan(meilleure.tauxAnnuel);
  });

  it("aucune offre : pas de meilleure offre", () => {
    expect(meilleureOffre(reponsesPreteurs(demande, situation({ tresorerie: centimes(0) }), preteurs, ctx))).toBeUndefined();
  });

  it("même demande, même situation : mêmes offres (déterministe)", () => {
    expect(reponsesPreteurs(demande, situation(), preteurs, ctx)).toEqual(reponsesPreteurs(demande, situation(), preteurs, ctx));
  });
});

describe("négociation", () => {
  const r = regles.negociation;
  it("chances : souplesse + note + fidélité, bornées ; les garanties sont plus dures", () => {
    const p = preteur("fonds_meridien");
    expect(chancesNegociation(p, "C", { bonusNegociation: 0 }, "taux", r)).toBe(0.5);
    expect(chancesNegociation(p, "A", { bonusNegociation: 0 }, "taux", r)).toBe(0.7);
    expect(chancesNegociation(p, "E", { bonusNegociation: 0 }, "taux", r)).toBe(0.3);
    expect(chancesNegociation(p, "A", { bonusNegociation: 0.15 }, "taux", r)).toBe(0.85);
    expect(chancesNegociation(p, "A", { bonusNegociation: 0.5 }, "taux", r)).toBe(0.9);
    expect(chancesNegociation(p, "C", { bonusNegociation: 0 }, "suretes", r)).toBe(0.35);
    expect(chancesNegociation(preteur("banque_faubourg"), "E", { bonusNegociation: 0 }, "taux", r)).toBe(0.05);
  });

  it("résultat déterministe : même société, prêteur, levier et mois donnent le même tirage", () => {
    const a = {
      entrepriseId: "societe-1",
      moisCourant: 300,
      preteur: preteur("fonds_meridien"),
      lettre: "C" as const,
      relation: { bonusNegociation: 0 },
      levier: "taux" as const,
      regles: r,
    };
    expect(negocier(a)).toEqual(negocier(a));
    // sur beaucoup de sociétés, la part de réussites suit les chances annoncées
    let reussites = 0;
    for (let i = 0; i < 400; i++) if (negocier({ ...a, entrepriseId: `societe-${i}` }).reussi) reussites++;
    expect(reussites / 400).toBeGreaterThan(0.4);
    expect(reussites / 400).toBeLessThan(0.6);
  });

  it("leviers : taux impossible au plancher, garanties impossibles sans sûreté obligatoire", () => {
    const o = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx));
    const l = leviersPossibles(o, preteur("fonds_meridien"));
    expect(l.find((x) => x.levier === "taux")!.possible).toBe(true);
    expect(l.find((x) => x.levier === "suretes")!.possible).toBe(false);
    const auPlancher = { ...o, tauxAnnuel: o.detailTaux.plancher };
    expect(leviersPossibles(auPlancher, preteur("fonds_meridien")).find((x) => x.levier === "taux")!.possible).toBe(false);
  });

  it("une négociation du taux réussie baisse le taux du montant du prêteur", () => {
    const sans = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx));
    const avec = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx, { negociation: { levier: "taux", reussi: true } }));
    const rate = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx, { negociation: { levier: "taux", reussi: false } }));
    expect(avec.tauxAnnuel).toBeCloseTo(sans.tauxAnnuel - 0.004, 6);
    expect(rate.tauxAnnuel).toBe(sans.tauxAnnuel);
  });
});

describe("relation bancaire", () => {
  it("niveaux : nouveau, client, fidèle, dégradée", () => {
    const p = preteur("banque_faubourg");
    expect(relationBancaire(undefined, p, regles.relation).niveau).toBe("nouveau");
    expect(relationBancaire({ preteurId: p.id, prets: 1, echeancesPayees: 3 }, p, regles.relation).niveau).toBe("client");
    const fidele = relationBancaire({ preteurId: p.id, prets: 1, echeancesPayees: 12 }, p, regles.relation);
    expect(fidele.niveau).toBe("fidele");
    expect(fidele.bonusNegociation).toBe(0.15);
    expect(fidele.effetTaux).toBeCloseTo(-0.0024, 6);
    const plafonne = relationBancaire({ preteurId: p.id, prets: 3, echeancesPayees: 100 }, p, regles.relation);
    expect(plafonne.effetTaux).toBeCloseTo(-0.003, 6);
    expect(relationBancaire({ preteurId: p.id, prets: 1, echeancesPayees: 30, incidents: 2 }, p, regles.relation).niveau).toBe("degradee");
  });
});

describe("écritures de signature", () => {
  it("mise à disposition 512/164 puis frais en charges 6228/512, chacune équilibrée", () => {
    const o = offreDe(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx));
    const [mad, frais] = ecrituresSignature(o, { idPret: "x", mois: 300 });
    expect(mad!.lignes).toEqual([
      { compte: "512", sens: "debit", montant: 2_000_000 },
      { compte: "164", sens: "credit", montant: 2_000_000 },
    ]);
    expect(frais!.lignes).toEqual([
      { compte: "6228", sens: "debit", montant: 50_000 },
      { compte: "512", sens: "credit", montant: 50_000 },
    ]);
  });

  it("sans frais ni sûretés : une seule écriture", () => {
    expect(ecrituresSignature({ montant: centimes(100), fraisDossier: centimes(0), coutSuretes: centimes(0), preteurNom: "x" }, { idPret: "y", mois: 1 })).toHaveLength(1);
  });
});

describe("ordre des refus", () => {
  it("la note passe avant le mode : on ne conseille pas l'amortissable à un dossier refusé de toute façon", () => {
    const r = reponsePreteur({ ...demande, mode: "in_fine" }, situation({ note: note("D") }), preteur("banque_faubourg"), ctx);
    expect(r).toMatchObject({ refus: { code: "note_insuffisante" } });
  });
});

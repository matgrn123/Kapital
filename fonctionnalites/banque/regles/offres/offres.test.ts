import { beforeEach, describe, expect, it, vi } from "vitest";
import { chargerParametresV1, chargerPreteursV1 } from "@kapital/content";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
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
import { reglesOffresDepuis, reglesPretPourOffres, type Preteur } from "./regles.js";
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
const reglesPret = reglesPretPourOffres(params);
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
  cafAnnuelle: centimes(6_000_000), // 5 000 € par mois
  echeancesMensuellesEnCours: centimes(0),
  noteProvisoire: false,
  ...s,
});

const demande: DemandeOffre = { objet: "equipement", montant: centimes(2_000_000), dureeMois: 36, mode: "amortissable" };
const stock: DemandeOffre = { objet: "tresorerie", montant: centimes(2_000_000), dureeMois: 12, mode: "amortissable" };

const offreDe = (r: ReturnType<typeof reponsePreteur>): OffreDetaillee => {
  if (r.statut !== "offre") throw new Error(`refus inattendu : ${r.refus.message}`);
  return r.offre;
};

const primeC = regles.risque.defaut.C * regles.risque.perteSansGarantie;

beforeEach(() => {
  exigences.suretes = [];
  exigences.dernierContexte = null;
});

describe("demande commune", () => {
  it("vérifie objet, mode, montant et durée de l'objet ; le crédit de stock dure 3 à 12 mois", () => {
    expect(verifierDemandeOffre(demande, reglesPret)).toEqual({ ok: true });
    expect(verifierDemandeOffre({ ...demande, objet: "voiture" }, reglesPret)).toMatchObject({ code: "objet_invalide" });
    expect(verifierDemandeOffre({ ...demande, mode: "bullet" }, reglesPret)).toMatchObject({ code: "mode_invalide" });
    expect(verifierDemandeOffre({ ...demande, montant: 10.5 }, reglesPret)).toMatchObject({ code: "montant_invalide" });
    expect(verifierDemandeOffre({ ...demande, montant: 0 }, reglesPret)).toMatchObject({ code: "montant_invalide" });
    expect(verifierDemandeOffre({ ...demande, dureeMois: 6 }, reglesPret)).toMatchObject({ code: "duree_hors_bornes" });
    expect(verifierDemandeOffre({ ...stock, dureeMois: 3 }, reglesPret)).toEqual({ ok: true });
    expect(verifierDemandeOffre({ ...stock, dureeMois: 24 }, reglesPret)).toMatchObject({ code: "duree_hors_bornes" });
  });
});

describe("offre d'un prêteur", () => {
  it("détaille le taux : €STR + marge de l'objet + prime (défaillance × perte) + ajustement − remise de l'objet préféré", () => {
    const o = offreDe(reponsePreteur(demande, situation(), preteur("banque_ateliers"), ctx));
    const d = o.detailTaux;
    expect(d.estr).toBe(0.02);
    expect(d.margeObjet).toBe(reglesPret.parObjet.equipement.margeSurEstr);
    expect(d.primeSansGarantie).toBeCloseTo(primeC, 6);
    expect(d.primeNote).toBeCloseTo(primeC, 6); // aucune garantie imposée ici
    expect(d.remiseObjetPrefere).toBe(0.002);
    expect(o.tauxAnnuel).toBeCloseTo(0.02 + 0.012 + primeC + 0.003 - 0.002, 6);
    expect(o.mensualite).toBe(o.echeancier[0]!.montant);
    expect(o.echeancier).toHaveLength(36);
  });

  it("un prêt d'équipement noté B à la Banque du Faubourg coûte environ 3,5 % avec l'€STR de décembre 2026", () => {
    const o = offreDe(reponsePreteur(demande, situation({ note: note("B") }), preteur("banque_faubourg"), { ...ctx, estrAnnuel: 0.0244 }));
    expect(o.tauxAnnuel).toBeGreaterThan(0.034);
    expect(o.tauxAnnuel).toBeLessThan(0.036);
  });

  it("coût total = intérêts + frais + sûretés ; TEG au-dessus du taux à cause des frais", () => {
    const o = offreDe(reponsePreteur(demande, situation(), preteur("pretons_ensemble"), ctx));
    expect(o.fraisDossier).toBe(60_000); // 3 % de 20 000 €
    expect(o.coutTotalCredit).toBe(o.interets + o.fraisDossier + o.coutSuretes);
    expect(o.montantRecu).toBe(2_000_000 - 60_000);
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
    const petit: DemandeOffre = { ...stock, montant: centimes(200_000) };
    const o = offreDe(reponsePreteur(petit, situation({ note: note("E"), valeurStocks: centimes(1_000_000) }), preteur("fonds_audace"), ctx));
    expect(o.fraisDossier).toBe(20_000); // minimum de 800 € ramené à 10 % de 2 000 €
  });

  it("in fine (crédit de stock) : mensualités d'intérêts, dernière échéance avec le capital, taux majoré", () => {
    const d: DemandeOffre = { ...stock, mode: "in_fine" };
    const o = offreDe(reponsePreteur(d, situation(), preteur("credit_vallee"), ctx));
    const a = offreDe(reponsePreteur(stock, situation(), preteur("credit_vallee"), ctx));
    expect(o.tauxAnnuel).toBeCloseTo(a.tauxAnnuel + regles.majorationInFine, 6);
    expect(o.mensualite).toBeLessThan(a.mensualite);
    expect(o.derniereEcheance).toBeGreaterThan(2_000_000);
    expect(o.coutTotalCredit).toBeGreaterThan(a.coutTotalCredit);
  });

  it("les garanties imposées réduisent la prime selon ce qu'elles rapporteraient ; une facultative baisse le taux et coûte", () => {
    exigences.suretes = [
      // caution sur la moitié du prêt, payée à 50 % : efface 25 % de la perte
      { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(1_000_000), cout: centimes(0) },
      { type: "garantie_publique", obligatoire: false, baisseTaux: 0.001, montantCouvert: centimes(1_000_000), cout: centimes(15_000) },
    ];
    const s = situation({ valeurMateriel: centimes(123) });
    const sans = offreDe(reponsePreteur(demande, s, preteur("credit_vallee"), ctx));
    expect(exigences.dernierContexte).toMatchObject({ profil: "banque", objet: "equipement", montant: 2_000_000, valeurMateriel: 123 });
    expect(sans.detailTaux.primeNote).toBeCloseTo(primeC * 0.75, 5);
    const avec = offreDe(reponsePreteur(demande, s, preteur("credit_vallee"), ctx, { suretesChoisies: ["garantie_publique"] }));
    expect(avec.tauxAnnuel).toBeCloseTo(sans.tauxAnnuel - 0.001, 6);
    expect(avec.coutSuretes).toBe(15_000);
    expect(avec.suretesChoisies).toEqual(["garantie_publique"]);
    // choisir une sûreté obligatoire ou inconnue ne baisse rien
    const autre = offreDe(reponsePreteur(demande, s, preteur("credit_vallee"), ctx, { suretesChoisies: ["caution_dirigeant", "hypotheque"] }));
    expect(autre.tauxAnnuel).toBe(sans.tauxAnnuel);
  });

  it("les sûretés ne retirent jamais plus que la prime de risque", () => {
    exigences.suretes = [
      { type: "garantie_publique", obligatoire: false, baisseTaux: 0.05, montantCouvert: centimes(2_000_000), cout: centimes(0) },
    ];
    const o = offreDe(reponsePreteur(demande, situation(), preteur("credit_vallee"), ctx, { suretesChoisies: ["garantie_publique"] }));
    expect(o.detailTaux.baisseSuretes).toBeCloseTo(o.detailTaux.primeNote, 6);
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

  it("l'offre montre la couverture des échéances et l'apport exigé ; la dette revérifiée à la signature est la dette après prêt", () => {
    const o = offreDe(reponsePreteur(demande, situation({ detteEnCours: centimes(500_000) }), preteur("banque_ateliers"), ctx));
    expect(o.couvertureEcheances).toBeCloseTo(500_000 / o.mensualite, 1);
    expect(o.apportExige).toBe(500_000); // 20 % du projet de 25 000 €
    expect(o.plafondEndettement).toBe(2_500_000);
  });
});

describe("refus motivés", () => {
  it("note insuffisante, avec le facteur qui pèse le plus", () => {
    const r = reponsePreteur(demande, situation({ note: note("D") }), preteur("banque_faubourg"), ctx);
    expect(r.statut).toBe("refus");
    if (r.statut === "refus") {
      expect(r.refus.code).toBe("note_insuffisante");
      expect(r.refus.message).toMatch(/note est D/);
      expect(r.refus.conseil).toMatch(/Le temps joue pour toi/);
    }
  });

  it("la Banque du Faubourg suit une note C si la garantie publique couvre le prêt, et l'impose", () => {
    expect(reponsePreteur(demande, situation(), preteur("banque_faubourg"), ctx)).toMatchObject({ refus: { code: "note_insuffisante" } });
    exigences.suretes = [
      { type: "garantie_publique", obligatoire: false, baisseTaux: 0.001, montantCouvert: centimes(1_000_000), cout: centimes(15_000) },
    ];
    const o = offreDe(reponsePreteur(demande, situation(), preteur("banque_faubourg"), ctx));
    expect(o.suretes.find((x) => x.type === "garantie_publique")).toMatchObject({ obligatoire: true, baisseTaux: 0 });
    expect(o.coutSuretes).toBe(15_000);
  });

  it("le Crédit de la Vallée accepte D pour l'immobilier, pas pour l'équipement", () => {
    const immo: DemandeOffre = { objet: "immobilier", montant: centimes(2_000_000), dureeMois: 120, mode: "amortissable" };
    expect(reponsePreteur(immo, situation({ note: note("D") }), preteur("credit_vallee"), ctx).statut).toBe("offre");
    expect(reponsePreteur(demande, situation({ note: note("D") }), preteur("credit_vallee"), ctx).statut).toBe("refus");
  });

  it("objet non financé, in fine non proposé (par le prêteur ou pour l'objet), durée trop longue", () => {
    const immo: DemandeOffre = { objet: "immobilier", montant: centimes(2_000_000), dureeMois: 120, mode: "amortissable" };
    expect(reponsePreteur(immo, situation(), preteur("banque_ateliers"), ctx)).toMatchObject({ refus: { code: "objet_non_finance" } });
    expect(reponsePreteur({ ...stock, mode: "in_fine" }, situation(), preteur("banque_ateliers"), ctx)).toMatchObject({
      refus: { code: "in_fine_non_propose", message: expect.stringMatching(/amortissable/) },
    });
    const r = reponsePreteur({ ...demande, mode: "in_fine" }, situation(), preteur("credit_vallee"), ctx);
    expect(r).toMatchObject({ refus: { code: "in_fine_non_propose", message: expect.stringMatching(/équipement/) } });
    expect(reponsePreteur({ ...immo, mode: "in_fine" }, situation(), preteur("credit_vallee"), ctx).statut).toBe("offre");
    expect(reponsePreteur({ ...demande, dureeMois: 72 }, situation({ note: note("D") }), preteur("pretons_ensemble"), ctx)).toMatchObject({
      refus: { code: "duree_trop_longue", dureeMaxMois: 60 },
    });
  });

  it("montant trop élevé propose le montant maximal", () => {
    const gros: DemandeOffre = { ...demande, montant: centimes(9_000_000) };
    const r = reponsePreteur(gros, situation({ tresorerie: centimes(100_000_000) }), preteur("banque_ateliers"), ctx);
    expect(r).toMatchObject({ refus: { code: "montant_trop_eleve", montantMaximal: 8_000_000 } });
  });

  it("apport insuffisant : la banque finance au plus 70 % d'un investissement", () => {
    const s = situation({ note: note("A"), tresorerie: centimes(500_000) });
    const r = reponsePreteur(demande, s, preteur("banque_faubourg"), ctx);
    // 20 000 € de prêt = 70 % d'un projet de 28 571 € : il faut 8 571,43 € d'apport
    expect(r).toMatchObject({ refus: { code: "apport_insuffisant", montantMaximal: 1_166_666 } });
    if (r.statut === "refus") expect(r.refus.message).toMatch(/70 %/);
    // le crédit de stock ne demande pas d'apport
    expect(reponsePreteur(stock, s, preteur("banque_faubourg"), ctx).statut).toBe("offre");
  });

  it("couverture insuffisante : les échéances doivent être couvertes par la CAF, avec le montant qui passe", () => {
    const s = situation({ cafAnnuelle: centimes(240_000) }); // 200 € par mois
    const r = reponsePreteur(demande, s, preteur("banque_ateliers"), ctx);
    expect(r).toMatchObject({ refus: { code: "couverture_insuffisante" } });
    if (r.statut !== "refus") return;
    expect(r.refus.message).toMatch(/exige 1,2 fois/);
    const max = r.refus.montantMaximal!;
    expect(max).toBeGreaterThan(400_000);
    expect(max).toBeLessThan(700_000);
    expect(reponsePreteur({ ...demande, montant: centimes(max - 100) }, s, preteur("banque_ateliers"), ctx).statut).toBe("offre");
    // les échéances déjà dues comptent
    expect(montantMaximalPreteur({ ...s, echeancesMensuellesEnCours: centimes(10_000) }, demande, preteur("banque_ateliers"), ctx)).toBeLessThan(max);
    // CAF négative : message dédié
    const neg = reponsePreteur(demande, situation({ cafAnnuelle: centimes(-100) }), preteur("banque_ateliers"), ctx);
    expect(neg).toMatchObject({ refus: { code: "couverture_insuffisante", message: expect.stringMatching(/ne dégage rien/) } });
  });

  it("note provisoire : le prêteur juge sur l'apport, pas sur la CAF", () => {
    const s = situation({ cafAnnuelle: centimes(0), noteProvisoire: true });
    const o = offreDe(reponsePreteur(demande, s, preteur("banque_ateliers"), ctx));
    expect(o.couvertureEcheances).toBeNull();
  });

  it("le dernier recours ne prête que sur le stock, au plus sa valeur de vente forcée", () => {
    const e = situation({ note: note("E"), cafAnnuelle: centimes(-1_000_000) });
    expect(reponsePreteur(stock, e, preteur("fonds_audace"), ctx)).toMatchObject({ refus: { code: "stock_insuffisant" } });
    const avecStock = { ...e, valeurStocks: centimes(5_000_000) };
    expect(reponsePreteur(stock, avecStock, preteur("fonds_audace"), ctx).statut).toBe("offre"); // 60 % de 50 000 € = 30 000 €
    expect(montantMaximalPreteur(avecStock, stock, preteur("fonds_audace"), ctx)).toBe(3_000_000);
    expect(reponsePreteur(demande, avecStock, preteur("fonds_audace"), ctx)).toMatchObject({ refus: { code: "objet_non_finance" } });
  });

  it("le fonds de dette privée ne fait plus d'offres", () => {
    expect(reponsePreteur(demande, situation(), preteur("fonds_meridien"), ctx)).toMatchObject({ refus: { code: "preteur_inactif" } });
    expect(montantMaximalPreteur(situation(), demande, preteur("fonds_meridien"), ctx)).toBe(0);
  });
});

describe("comparaison", () => {
  it("cinq réponses (prêteurs actifs), la meilleure offre a le coût total le plus bas", () => {
    const reps = reponsesPreteurs(demande, situation(), preteurs, ctx);
    expect(reps).toHaveLength(5);
    expect(reps.map((r) => r.preteur.id)).not.toContain("fonds_meridien");
    const meilleure = meilleureOffre(reps)!;
    const offres = reps.flatMap((r) => (r.statut === "offre" ? [r.offre] : []));
    expect(offres.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...offres.map((o) => o.coutTotalCredit))).toBe(meilleure.coutTotalCredit);
    // la plateforme coûte plus cher qu'une banque pour le même dossier
    const plateforme = offres.find((o) => o.preteurId === "pretons_ensemble")!;
    expect(plateforme.tauxAnnuel).toBeGreaterThan(meilleure.tauxAnnuel + 0.03);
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
    const p = preteur("fonds_audace");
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
      preteur: preteur("fonds_audace"),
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
    const o = offreDe(reponsePreteur(demande, situation(), preteur("pretons_ensemble"), ctx));
    const l = leviersPossibles(o, preteur("pretons_ensemble"));
    expect(l.find((x) => x.levier === "taux")!.possible).toBe(true);
    expect(l.find((x) => x.levier === "suretes")!.possible).toBe(false);
    const auPlancher = { ...o, tauxAnnuel: o.detailTaux.plancher };
    expect(leviersPossibles(auPlancher, preteur("pretons_ensemble")).find((x) => x.levier === "taux")!.possible).toBe(false);
  });

  it("une négociation du taux réussie baisse le taux du montant du prêteur", () => {
    const sans = offreDe(reponsePreteur(demande, situation(), preteur("pretons_ensemble"), ctx));
    const avec = offreDe(reponsePreteur(demande, situation(), preteur("pretons_ensemble"), ctx, { negociation: { levier: "taux", reussi: true } }));
    const rate = offreDe(reponsePreteur(demande, situation(), preteur("pretons_ensemble"), ctx, { negociation: { levier: "taux", reussi: false } }));
    expect(avec.tauxAnnuel).toBeCloseTo(sans.tauxAnnuel - 0.003, 6);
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
    const o = offreDe(reponsePreteur(demande, situation(), preteur("pretons_ensemble"), ctx));
    const [mad, frais] = ecrituresSignature(o, { idPret: "x", mois: 300 });
    expect(mad!.lignes).toEqual([
      { compte: "512", sens: "debit", montant: 2_000_000 },
      { compte: "164", sens: "credit", montant: 2_000_000 },
    ]);
    expect(frais!.lignes).toEqual([
      { compte: "6228", sens: "debit", montant: 60_000 },
      { compte: "512", sens: "credit", montant: 60_000 },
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

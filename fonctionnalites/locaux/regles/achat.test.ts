import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { enEquilibre, enregistrer, planComptableV1, soldeCompte, type GrandLivre } from "../../../noyau/regles/comptabilite/index.js";
import { cloturerMois } from "../../../noyau/regles/moteur/cloture.js";
import { cumulVide } from "../../../noyau/regles/moteur/donneesMois.js";
import { reglesPretDepuis } from "../../banque/regles/capacite.js";
import type { Entreprise } from "../../../noyau/regles/types/entreprise.js";
import { centimes, idEntreprise, idPret, moisJeu } from "../../../noyau/regles/types/primitifs.js";
import { ecrituresMensuellesBail, nouveauBail } from "./bail.js";
import { ecrituresSignatureBail } from "./entree.js";
import {
  acheterLocal,
  apportMinimal,
  ecritureAmortissementConstruction,
  ecritureEntretienLocal,
  fraisAcquisition,
  parametresAchatDepuis,
} from "./achat.js";
import { postesALaSignature } from "../../production/regles/atelier/effetsPlan.js";
import { chargerModulesV1 } from "@kapital/content";

const MODULES_CATALOGUE = chargerModulesV1();

const PARAMS = chargerParametresV1();
const REGLES = reglesPretDepuis(PARAMS);
const PETIT = chargerBatimentsV1().find((b) => b.id === "petit_atelier")!;
const BATIMENT = {
  id: PETIT.id,
  surfaceM2: PETIT.surface_m2,
  prixAchat: centimes(PETIT.prix_achat_centimes),
  chargesMensuelles: centimes(PETIT.charges_mensuelles_centimes),
  amenagement: centimes(PETIT.amenagement_centimes),
};
const GRANDE_USINE = chargerBatimentsV1().find((b) => b.id === "grande_usine")!;
const ESTR = REGLES.estrDeSecoursAnnuel;
/** Calculs à la main faits sans prime de risque : on la neutralise ici (testée à part). */
const PARAMS_SANS_PRIME = {
  ...PARAMS,
  pret_prime_risque_endettement_max: { ...PARAMS["pret_prime_risque_endettement_max"]!, valeur: 0 },
  pret_prime_risque_par_mois_decouvert: { ...PARAMS["pret_prime_risque_par_mois_decouvert"]!, valeur: 0 },
};

function demande(o: Partial<Parameters<typeof acheterLocal>[0]> = {}): Parameters<typeof acheterLocal>[0] {
  return {
    idEntreprise: "ent_achat",
    mois: moisJeu(0),
    batiment: BATIMENT,
    apport: undefined,
    dureePretMois: undefined,
    tauxEstrAnnuel: ESTR,
    tresorerie: centimes(100_000_000),
    detteEnCours: centimes(0),
    params: PARAMS_SANS_PRIME,
    ...o,
  };
}

function ok(r: ReturnType<typeof acheterLocal>) {
  if (!r.ok) throw new Error(`refus inattendu : ${r.code} ${r.message}`);
  return r;
}

describe("paramètres de l'achat", () => {
  it("lit l'apport minimal (20 %), la durée d'amortissement et la durée du prêt dans les paramètres", () => {
    const p = parametresAchatDepuis(PARAMS);
    expect(p.apportMinimalRatio).toBe(0.2);
    expect(p.fraisAcquisitionRatio).toBe(0.08);
    expect(p.dureeAmortissementMois).toBe(300);
    expect(p.dureePretMois).toBe(180);
    // la durée du prêt par défaut reste dans les bornes du prêt immobilier
    expect(p.dureePretMois).toBeGreaterThanOrEqual(REGLES.parObjet.immobilier.dureeMinMois);
    expect(p.dureePretMois).toBeLessThanOrEqual(REGLES.parObjet.immobilier.dureeMaxMois);
  });

  it("l'apport minimal du plus petit local (110 000 €) est de 22 000 €, ses frais d'achat de 8 800 €", () => {
    expect(BATIMENT.prixAchat).toBe(11_000_000);
    expect(apportMinimal(BATIMENT.prixAchat, parametresAchatDepuis(PARAMS))).toBe(2_200_000);
    expect(fraisAcquisition(BATIMENT.prixAchat, parametresAchatDepuis(PARAMS))).toBe(880_000);
  });
});

describe("acheterLocal : décision", () => {
  it("le taux du prêt immobilier inclut la prime de risque (endettement, découvert)", () => {
    const sans = ok(acheterLocal(demande({ params: PARAMS })));
    const p = PARAMS;
    const ratio = sans.montantPret / 100_000_000;
    const primeEndettement = p["pret_prime_risque_endettement_max"]!.valeur *
      Math.min(ratio / p["pret_prime_risque_ratio_endettement_prime_pleine"]!.valeur, 1);
    expect(sans.tauxAnnuel).toBeCloseTo(ESTR + p["pret_marge_estr_immobilier"]!.valeur + primeEndettement, 10);
    const decouvert = ok(acheterLocal(demande({ params: PARAMS, moisDecouvertConsecutifs: 1 })));
    expect(decouvert.tauxAnnuel - sans.tauxAnnuel).toBeCloseTo(p["pret_prime_risque_par_mois_decouvert"]!.valeur, 10);
  });

  it("accepte avec l'apport minimal : prêt immobilier de 80 %, taux = €STR + marge immobilier", () => {
    const r = ok(acheterLocal(demande()));
    expect(r.apport).toBe(2_200_000);
    expect(r.montantPret).toBe(8_800_000);
    expect(r.dureePretMois).toBe(180);
    expect(r.tauxAnnuel).toBeCloseTo(0.0265 + 0.015, 10);
    expect(r.echeancier).toHaveLength(180);
    expect(r.achat).toEqual({
      prixAchat: 11_000_000,
      apport: 2_200_000,
      chargesMensuelles: 15_000,
      moisAchat: 0,
      dureeAmortissementMois: 300,
      fraisAcquisition: 880_000,
      amenagement: 400_000,
    });
  });

  it("l'achat coûte comptant l'apport (20 % du prix) + les frais d'achat (8 %) + l'aménagement", () => {
    const r = ok(acheterLocal(demande()));
    expect(r.fraisAcquisition).toBe(880_000);
    expect(r.amenagement).toBe(400_000);
    expect(r.sortieTresorerie).toBe(2_200_000 + 880_000 + 400_000);
  });

  it("passe les écritures : 213 au prix + frais, 2135 pour l'aménagement, 164 pour le prêt ; équilibré", () => {
    const r = ok(acheterLocal(demande()));
    let gl: GrandLivre = planComptableV1();
    for (const e of r.ecritures) {
      gl = enregistrer(gl, e);
      expect(enEquilibre(gl)).toBe(true);
    }
    expect(soldeCompte(gl, "213")).toBe(11_880_000);
    expect(soldeCompte(gl, "2135")).toBe(400_000);
    expect(soldeCompte(gl, "164")).toBe(8_800_000);
    // la banque ne perd que l'apport, les frais et l'aménagement : −3 480 000
    expect(soldeCompte(gl, "512")).toBe(-3_480_000);
  });

  it("achat de la grande usine : 560 000 €, frais 44 800 €, aménagement 20 000 €, prêt de 448 000 €", () => {
    const usine = {
      id: GRANDE_USINE.id,
      surfaceM2: GRANDE_USINE.surface_m2,
      prixAchat: centimes(GRANDE_USINE.prix_achat_centimes),
      chargesMensuelles: centimes(GRANDE_USINE.charges_mensuelles_centimes),
      amenagement: centimes(GRANDE_USINE.amenagement_centimes),
    };
    const r = ok(acheterLocal(demande({ batiment: usine })));
    expect(r.apport).toBe(11_200_000);
    expect(r.montantPret).toBe(44_800_000);
    expect(r.fraisAcquisition).toBe(4_480_000);
    expect(r.sortieTresorerie).toBe(11_200_000 + 4_480_000 + 2_000_000);
    let gl: GrandLivre = planComptableV1();
    for (const e of r.ecritures) gl = enregistrer(gl, e);
    expect(soldeCompte(gl, "213")).toBe(60_480_000);
    expect(soldeCompte(gl, "2135")).toBe(2_000_000);
    expect(soldeCompte(gl, "512")).toBe(-17_680_000);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("sans frais ni aménagement (paramètre à 0, bâtiment sans aménagement) : comme avant", () => {
    const sansFrais = {
      ...PARAMS_SANS_PRIME,
      achat_frais_acquisition_ratio: { ...PARAMS["achat_frais_acquisition_ratio"]!, valeur: 0 },
    };
    const r = ok(acheterLocal(demande({ params: sansFrais, batiment: { ...BATIMENT, amenagement: centimes(0) } })));
    expect(r.ecritures.map((e) => e.id.split("_")[0])).toEqual(["pret", "achat"]);
    expect(r.sortieTresorerie).toBe(2_200_000);
  });

  it("un apport plus élevé réduit le prêt", () => {
    const r = ok(acheterLocal(demande({ apport: centimes(3_000_000) })));
    expect(r.montantPret).toBe(8_000_000);
  });

  it("refuse un apport sous le minimum, avec le manque chiffré", () => {
    const r = acheterLocal(demande({ apport: centimes(1_000_000) }));
    expect(r).toMatchObject({ ok: false, code: "apport_insuffisant", manque: 1_200_000 });
    expect(!r.ok && r.message).toMatch(/22\s?000,00 €/);
  });

  it("refuse si la trésorerie ne couvre pas apport + frais + aménagement, avec le manque chiffré", () => {
    // il faut 3 480 000 comptant : avec 3 000 000 il manque 480 000
    const r = acheterLocal(demande({ tresorerie: centimes(3_000_000), detteEnCours: centimes(0) }));
    expect(r).toMatchObject({ ok: false, code: "tresorerie_insuffisante", manque: 480_000 });
    expect(!r.ok && r.message).toMatch(/4\s?800,00 €/);
  });

  it("3D-7 : détenir déjà un local n'empêche plus d'en acheter un autre ; les écritures portent l'id du local", () => {
    const r = ok(acheterLocal(demande({ idLocal: "local_b" })));
    expect(r.ecritures.map((e) => e.id)).toEqual(r.ecritures.map((e) => e.id).filter((id) => id.endsWith("_local_b")));
  });

  it("respecte la capacité d'emprunt : dette totale au plus 10 fois la trésorerie (refus chiffré du moteur)", () => {
    // trésorerie 9 000 000 : plafond de dette 90 000 000 ; dette en cours 85 000 000 + prêt 8 800 000 = 93 800 000
    const r = acheterLocal(demande({ tresorerie: centimes(9_000_000), detteEnCours: centimes(85_000_000) }));
    expect(r).toMatchObject({ ok: false, code: "endettement_excessif", manque: 3_800_000 });
  });

  it("respecte le plafond d'un prêt immobilier (500 000 €) : un local à 700 000 € exige plus d'apport", () => {
    const b = { ...BATIMENT, prixAchat: centimes(70_000_000) };
    const refus = acheterLocal(demande({ batiment: b, tresorerie: centimes(500_000_000) }));
    // 80 % de 70 000 000 = 56 000 000 > 50 000 000
    expect(refus).toMatchObject({ ok: false, code: "plafond_pret_depasse", manque: 6_000_000 });
    const accepte = ok(acheterLocal(demande({ batiment: b, tresorerie: centimes(500_000_000), apport: centimes(20_000_000) })));
    expect(accepte.montantPret).toBe(50_000_000);
  });

  it("refuse une durée de prêt hors des bornes de l'immobilier", () => {
    expect(acheterLocal(demande({ dureePretMois: 24 }))).toMatchObject({ ok: false, code: "duree_hors_bornes" });
  });
});

describe("amortissement et entretien", () => {
  const achat = ok(acheterLocal(demande())).achat;

  it("pas d'amortissement le mois de l'achat, puis (prix + frais) / 300 chaque mois", () => {
    expect(ecritureAmortissementConstruction("e", moisJeu(0), achat)).toBeNull();
    const m1 = ecritureAmortissementConstruction("e", moisJeu(1), achat)!;
    // (11 000 000 + 880 000) / 300 = 39 600
    expect(m1.lignes).toEqual([
      { compte: "681", sens: "debit", montant: 39_600 },
      { compte: "2813", sens: "credit", montant: 39_600 },
    ]);
  });

  it("l'arrondi cumulé reste exact quand la division ne tombe pas juste", () => {
    const a = { ...achat, prixAchat: centimes(42_857_000), fraisAcquisition: centimes(0) };
    // 42 857 000 / 300 = 142 856,67 -> 142 857
    expect(ecritureAmortissementConstruction("e", moisJeu(1), a)!.lignes[0]!.montant).toBe(142_857);
  });

  it("la somme des 300 mensualités est exactement le prix + les frais, et rien après", () => {
    let total = 0;
    for (let m = 1; m <= 300; m++) {
      const e = ecritureAmortissementConstruction("e", moisJeu(m), achat);
      total += e?.lignes[0]?.montant ?? 0;
    }
    expect(total).toBe(11_880_000);
    expect(ecritureAmortissementConstruction("e", moisJeu(301), achat)).toBeNull();
  });

  it("l'entretien est passé en 614 au montant du catalogue ; rien si le montant est nul", () => {
    expect(ecritureEntretienLocal("e", moisJeu(3), achat)?.lignes).toEqual([
      { compte: "614", sens: "debit", montant: 15_000 },
      { compte: "512", sens: "credit", montant: 15_000 },
    ]);
    expect(ecritureEntretienLocal("e", moisJeu(3), { ...achat, chargesMensuelles: centimes(0) })).toBeNull();
  });
});

describe("louer ou acheter le même local pendant 24 mois (calcul à la main)", () => {
  /*
   * Local : petit atelier, 100 m2, petite ville. Catalogue : prix 110 000,00 €, loyer 900,00 €/mois,
   * charges 150,00 €/mois, aménagement 4 000,00 €. Signature au mois 0, puis 24 clôtures (mois 1 à 24).
   * Aucune vente, aucun salarié : seul le local joue. Montants en centimes.
   *
   * LOUER
   *   dépôt de garantie (3 mois de loyer)            270 000   (275, argent bloqué)
   *   caution bancaire (6 mois de loyer)             540 000   (275, argent bloqué)
   *   aménagement                                    400 000   (2135, amorti sur 120 mois)
   *   loyers      24 x 90 000                      2 160 000   (613)
   *   charges     24 x 15 000                        360 000   (614)
   *   amortissement aménagement : 400 000 x 24 / 120  80 000   (681 / 28135)
   *   charges de l'exercice (résultat)             2 600 000   (2 160 000 + 360 000 + 80 000)
   *   sortie de banque : 270 000 + 540 000 + 400 000 + 2 160 000 + 360 000 = 3 730 000
   *
   * ACHETER (apport 20 %, prêt immobilier 80 % sur 180 mois)
   *   apport      20 % x 11 000 000                2 200 000
   *   frais d'achat 8 % x 11 000 000                 880 000   (ajoutés au coût de la construction, 213)
   *   aménagement                                    400 000   (2135)
   *   prêt        11 000 000 - 2 200 000           8 800 000
   *   taux annuel €STR de secours 2,65 % + marge immobilier 1,5 % = 4,15 %
   *   taux mensuel i = 0,0415 / 12 = 0,00345833...
   *   mensualité  M = 8 800 000 x i / (1 - (1 + i)^-180) = 65 756 (arrondie au centime)
   *   intérêt du mois k = arrondi(capital restant x i), capital remboursé = M - intérêt
   *     (tableau déroulé mois par mois, à part du moteur) :
   *     intérêts des 24 premiers mois                 695 813  (661)
   *     capital remboursé en 24 mois                  882 331  (164)
   *     capital restant dû après 24 mois            7 917 669  (8 800 000 - 882 331)
   *     décaissé pour le prêt : 24 x 65 756         1 578 144  (= 695 813 + 882 331)
   *   amortissement de la construction : (11 000 000 + 880 000) / 300 mois = 39 600 par mois
   *     24 mois : 39 600 x 24                         950 400  (681 / 2813)
   *     valeur nette du local après 24 mois        10 929 600  (11 880 000 - 950 400)
   *   amortissement aménagement 24 mois               80 000  (681 / 28135)
   *   charges d'entretien 24 x 15 000                360 000  (614, plus de loyer)
   *   charges de l'exercice : 360 000 + 950 400 + 80 000 + 695 813 = 2 086 213
   *   sortie de banque : 2 200 000 + 880 000 + 400 000 + 360 000 + 1 578 144 = 5 418 144
   *
   * ÉCARTS (acheter - louer)
   *   résultat : 2 086 213 - 2 600 000 = -513 787 (sur 24 mois acheter coûte 5 137,87 € de moins
   *     en résultat : le loyer de 900 € dépasse l'intérêt et l'amortissement du local)
   *   banque : 5 418 144 - 3 730 000 = 1 688 144 de plus décaissés
   *   patrimoine (actif - dettes) : la variation est égale au résultat dans les deux cas
   *     (louer : -2 600 000 ; acheter : -2 086 213).
   *     Acheter : banque -5 418 144 + local 10 929 600 + aménagement net 320 000 - dette 7 917 669
   *       = -2 086 213.
   *     Louer : banque -3 730 000 + dépôt et caution 810 000 + aménagement net 320 000 = -2 600 000.
   */
  const MOIS = 24;
  const tresoDepart = centimes(100_000_000);

  function base(o: Partial<Entreprise>): Entreprise {
    return {
      id: idEntreprise("ent_achat"),
      nom: "Murs SAS",
      gamme: "milieu",
      etape: 2,
      proprietaire: { type: "pnj" },
      statut: "active",
      tresorerie: tresoDepart,
      stocksMatiere: [],
      stocksFinis: [],
      salaries: [],
      ateliers: [],
      marque: { notoriete: 50, desirabilite: 50 },
      prets: [],
      catalogue: [],
      ...o,
    };
  }

  function derouler(depart: Entreprise, glDepart: GrandLivre): { gl: GrandLivre; fin: Entreprise } {
    let gl = glDepart;
    let e = depart;
    for (let m = 1; m <= MOIS; m++) {
      const r = cloturerMois(
        e,
        cumulVide(moisJeu(m), e.tresorerie),
        { tvaAPayerCeMois: centimes(0), moisDecouvertConsecutifs: 0 },
        PARAMS,
        moisJeu(m),
      );
      for (const ec of r.ecritures) gl = enregistrer(gl, ec);
      e = r.entrepriseApres;
    }
    return { gl, fin: e };
  }

  function louer() {
    const bail = nouveauBail({
      loyerMensuel: centimes(PETIT.loyer_mensuel_centimes),
      chargesMensuelles: centimes(PETIT.charges_mensuelles_centimes),
      amenagement: centimes(PETIT.amenagement_centimes),
      moisSignature: moisJeu(0),
      params: PARAMS,
    });
    const gl = ecrituresSignatureBail("ent_achat", moisJeu(0), bail).reduce(enregistrer, planComptableV1());
    const e = base({
      tresorerie: centimes(tresoDepart - bail.depotGarantie - (bail.cautionBancaire ?? 0) - (bail.amenagement ?? 0)),
      ateliers: [{ surfaceM2: PETIT.surface_m2, loyerMensuel: centimes(PETIT.loyer_mensuel_centimes), modules: postesALaSignature(0, MODULES_CATALOGUE), bail }],
    });
    return derouler(e, gl);
  }

  function acheter() {
    const r = ok(acheterLocal(demande()));
    let gl = planComptableV1();
    for (const ec of r.ecritures) gl = enregistrer(gl, ec);
    const e = base({
      tresorerie: centimes(tresoDepart - r.sortieTresorerie),
      ateliers: [{ surfaceM2: PETIT.surface_m2, loyerMensuel: centimes(0), modules: postesALaSignature(0, MODULES_CATALOGUE), achat: r.achat }],
      prets: [
        {
          id: idPret("pret_achat"),
          objet: "immobilier",
          capitalInitial: r.montantPret,
          capitalRestant: r.montantPret,
          tauxAnnuel: r.tauxAnnuel,
          dureeTotaleMois: r.dureePretMois,
          moisDebut: moisJeu(0),
        },
      ],
    });
    return derouler(e, gl);
  }

  it("louer : loyers, charges, dépôt et caution gardés, banque et résultat comme à la main", () => {
    const { gl, fin } = louer();
    expect(soldeCompte(gl, "613")).toBe(2_160_000);
    expect(soldeCompte(gl, "614")).toBe(360_000);
    expect(soldeCompte(gl, "275")).toBe(810_000);
    expect(soldeCompte(gl, "2135")).toBe(400_000);
    expect(soldeCompte(gl, "681")).toBe(80_000);
    expect(soldeCompte(gl, "28135")).toBe(80_000);
    expect(soldeCompte(gl, "512")).toBe(-3_730_000);
    expect(soldeCompte(gl, "213")).toBe(0);
    expect(enEquilibre(gl)).toBe(true);
    expect(fin.tresorerie).toBe(tresoDepart - 3_730_000);
  });

  it("acheter : 213, amortissements, intérêts, capital restant, banque comme à la main", () => {
    const { gl, fin } = acheter();
    expect(soldeCompte(gl, "613")).toBe(0);
    expect(soldeCompte(gl, "614")).toBe(360_000);
    expect(soldeCompte(gl, "681")).toBe(950_400 + 80_000);
    expect(soldeCompte(gl, "2813")).toBe(950_400);
    expect(soldeCompte(gl, "28135")).toBe(80_000);
    expect(soldeCompte(gl, "213")).toBe(11_880_000);
    expect(soldeCompte(gl, "2135")).toBe(400_000);
    expect(soldeCompte(gl, "661")).toBe(695_813);
    expect(soldeCompte(gl, "164")).toBe(7_917_669);
    expect(soldeCompte(gl, "512")).toBe(-5_418_144);
    expect(enEquilibre(gl)).toBe(true);
    expect(fin.tresorerie).toBe(tresoDepart - 5_418_144);
    expect(fin.prets[0]?.capitalRestant).toBe(7_917_669);
  });

  it("écarts acheter - louer : −513 787 de charges, +1 688 144 de banque, même écart de patrimoine", () => {
    const l = louer().gl;
    const a = acheter().gl;
    const chargesLouer = soldeCompte(l, "613") + soldeCompte(l, "614") + soldeCompte(l, "661") + soldeCompte(l, "681");
    const chargesAcheter = soldeCompte(a, "613") + soldeCompte(a, "614") + soldeCompte(a, "661") + soldeCompte(a, "681");
    expect(chargesLouer).toBe(2_600_000);
    expect(chargesAcheter).toBe(2_086_213);
    expect(chargesAcheter - chargesLouer).toBe(-513_787);
    expect(soldeCompte(a, "512") - soldeCompte(l, "512")).toBe(-1_688_144);

    const patrimoine = (gl: GrandLivre) =>
      soldeCompte(gl, "512") +
      soldeCompte(gl, "275") +
      soldeCompte(gl, "213") +
      soldeCompte(gl, "2135") -
      soldeCompte(gl, "2813") -
      soldeCompte(gl, "28135") -
      soldeCompte(gl, "164");
    expect(patrimoine(l)).toBe(-2_600_000);
    expect(patrimoine(a)).toBe(-2_086_213);
  });

  it("le loyer n'est plus payé une fois propriétaire (aucune écriture 613)", () => {
    const e = ecrituresMensuellesBail("ent_achat", moisJeu(1), centimes(0), centimes(0));
    expect(e).toHaveLength(0);
  });
});

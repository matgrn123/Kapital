import { chargerBatimentsV1, chargerModulesV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { enEquilibre, enregistrer, planComptableV1, soldeCompte, type GrandLivre } from "../../../noyau/regles/comptabilite/index.js";
import { cloturerMois } from "../../../noyau/regles/moteur/cloture.js";
import { cumulVide } from "../../../noyau/regles/moteur/donneesMois.js";
import type { Entreprise } from "../../../noyau/regles/types/entreprise.js";
import { centimes, idEntreprise, moisJeu } from "../../../noyau/regles/types/primitifs.js";
import { postesALaSignature } from "../../production/regles/atelier/effetsPlan.js";
import { donnerConge, nouveauBail, parametresBailDepuis } from "./bail.js";
import {
  coutEntreeBail,
  ecritureAmortissementAmenagement,
  ecritureSortieAmenagement,
  ecrituresSignatureBail,
} from "./entree.js";
import { prixSelonVille } from "./ville.js";

const PARAMS = chargerParametresV1();
const MODULES = chargerModulesV1();
const ATELIER = chargerBatimentsV1().find((b) => b.id === "petit_atelier")!;
const DUREE = parametresBailDepuis(PARAMS).amortissementAmenagementMois;

function bailAtelier(ville: "petite" | "grande", mois = 0) {
  const prix = prixSelonVille(ATELIER, ville, PARAMS);
  return nouveauBail({
    loyerMensuel: centimes(prix.loyerMensuel),
    chargesMensuelles: centimes(prix.chargesMensuelles),
    amenagement: centimes(prix.amenagement),
    moisSignature: moisJeu(mois),
    params: PARAMS,
  });
}

describe("coût d'entrée d'un bail", () => {
  it("atelier en petite ville : dépôt 2 700 € + caution 5 400 € + aménagement 4 000 € = 12 100 €", () => {
    const c = coutEntreeBail(bailAtelier("petite"));
    expect(c).toEqual({ depot: 270_000, caution: 540_000, amenagement: 400_000, total: 1_210_000 });
  });

  it("atelier en grande ville : loyer × 1,6, donc dépôt 4 320 € + caution 8 640 € + aménagement 4 000 €", () => {
    const c = coutEntreeBail(bailAtelier("grande"));
    expect(c).toEqual({ depot: 432_000, caution: 864_000, amenagement: 400_000, total: 1_696_000 });
  });
});

describe("signature du bail : trois écritures équilibrées", () => {
  it("dépôt 275, caution 275, aménagement 2135, tout payé par la banque : −12 100 € de banque, +12 100 € d'actif", () => {
    const ecritures = ecrituresSignatureBail("ent_1", moisJeu(0), bailAtelier("petite"));
    expect(ecritures.map((e) => e.lignes)).toEqual([
      [
        { compte: "275", sens: "debit", montant: 270_000 },
        { compte: "512", sens: "credit", montant: 270_000 },
      ],
      [
        { compte: "275", sens: "debit", montant: 540_000 },
        { compte: "512", sens: "credit", montant: 540_000 },
      ],
      [
        { compte: "2135", sens: "debit", montant: 400_000 },
        { compte: "512", sens: "credit", montant: 400_000 },
      ],
    ]);
    let gl: GrandLivre = planComptableV1();
    for (const e of ecritures) {
      gl = enregistrer(gl, e);
      expect(enEquilibre(gl)).toBe(true);
    }
    expect(soldeCompte(gl, "512")).toBe(-1_210_000);
    expect(soldeCompte(gl, "275") + soldeCompte(gl, "2135")).toBe(1_210_000);
  });

  it("identifiants distincts, suffixés par l'id du local", () => {
    const ids = ecrituresSignatureBail("ent_1", moisJeu(2), bailAtelier("petite"), "w1").map((e) => e.id);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id.endsWith("_w1")).toBe(true);
  });

  it("sans caution ni aménagement (ancien bail) : seule l'écriture du dépôt", () => {
    const ancien = { depotGarantie: centimes(250_000), chargesMensuelles: centimes(0), moisSignature: moisJeu(0), moisFin: null };
    expect(ecrituresSignatureBail("ent_1", moisJeu(0), ancien)).toHaveLength(1);
  });
});

describe("amortissement de l'aménagement", () => {
  it("rien le mois de la signature, puis aménagement / 120 chaque mois (681 / 28135)", () => {
    expect(ecritureAmortissementAmenagement("e", moisJeu(0), centimes(400_000), moisJeu(0), DUREE)).toBeNull();
    const m1 = ecritureAmortissementAmenagement("e", moisJeu(1), centimes(400_000), moisJeu(0), DUREE)!;
    expect(m1.lignes).toEqual([
      { compte: "681", sens: "debit", montant: 3_333 },
      { compte: "28135", sens: "credit", montant: 3_333 },
    ]);
  });

  it("la somme des 120 mensualités est exactement l'aménagement, et rien après", () => {
    let total = 0;
    for (let m = 1; m <= DUREE; m++) {
      total += ecritureAmortissementAmenagement("e", moisJeu(m), centimes(400_000), moisJeu(0), DUREE)?.lignes[0]?.montant ?? 0;
    }
    expect(total).toBe(400_000);
    expect(ecritureAmortissementAmenagement("e", moisJeu(DUREE + 1), centimes(400_000), moisJeu(0), DUREE)).toBeNull();
  });

  it("rien à amortir sans aménagement", () => {
    expect(ecritureAmortissementAmenagement("e", moisJeu(5), centimes(0), moisJeu(0), DUREE)).toBeNull();
  });
});

describe("sortie de l'aménagement à la fin du bail", () => {
  const bail = { ...bailAtelier("petite"), moisFin: moisJeu(24) };

  it("solde 2135 et 28135 ; la valeur restante part en charge (675)", () => {
    // 24 mois amortis : 400 000 × 24 / 120 = 80 000 ; reste 320 000
    const e = ecritureSortieAmenagement("e", moisJeu(24), bail, DUREE)!;
    expect(e.lignes).toEqual([
      { compte: "675", sens: "debit", montant: 320_000 },
      { compte: "28135", sens: "debit", montant: 80_000 },
      { compte: "2135", sens: "credit", montant: 400_000 },
    ]);
    let gl = planComptableV1();
    for (const s of ecrituresSignatureBail("e", moisJeu(0), bail)) gl = enregistrer(gl, s);
    gl = enregistrer(gl, { id: "amort_cumul", mois: moisJeu(24), libelle: "Amortissements cumulés", lignes: [
      { compte: "681", sens: "debit", montant: centimes(80_000) },
      { compte: "28135", sens: "credit", montant: centimes(80_000) },
    ] });
    gl = enregistrer(gl, e);
    expect(soldeCompte(gl, "2135")).toBe(0);
    expect(soldeCompte(gl, "28135")).toBe(0);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("rien si le bail n'a pas d'aménagement", () => {
    expect(ecritureSortieAmenagement("e", moisJeu(24), { ...bail, amenagement: centimes(0) }, DUREE)).toBeNull();
  });
});

describe("clôture d'un mois : un atelier loué avec aménagement", () => {
  const FIN = { tvaAPayerCeMois: centimes(0), moisDecouvertConsecutifs: 0 };

  function entreprise(bail: ReturnType<typeof bailAtelier>, tresorerie: number): Entreprise {
    return {
      id: idEntreprise("ent_entree"),
      nom: "Entrée SAS",
      gamme: "milieu",
      etape: 2,
      proprietaire: { type: "pnj" },
      statut: "active",
      tresorerie: centimes(tresorerie),
      stocksMatiere: [],
      stocksFinis: [],
      salaries: [],
      ateliers: [
        {
          id: "w1",
          batimentId: ATELIER.id,
          surfaceM2: ATELIER.surface_m2,
          loyerMensuel: centimes(ATELIER.loyer_mensuel_centimes),
          modules: postesALaSignature(0, MODULES),
          bail,
        },
      ],
      marque: { notoriete: 50, desirabilite: 50 },
      prets: [],
      catalogue: [],
    };
  }

  function cloturer(e: Entreprise, mois: number) {
    return cloturerMois(e, cumulVide(moisJeu(mois), e.tresorerie), FIN, PARAMS, moisJeu(mois));
  }

  it("le mois suivant la signature : loyer, charges et 3 333 d'amortissement de l'aménagement", () => {
    const r = cloturer(entreprise(bailAtelier("petite"), 10_000_000), 1);
    const gl = r.ecritures.reduce(enregistrer, planComptableV1());
    expect(soldeCompte(gl, "613")).toBe(90_000);
    expect(soldeCompte(gl, "614")).toBe(15_000);
    expect(soldeCompte(gl, "681")).toBe(3_333);
    expect(soldeCompte(gl, "28135")).toBe(3_333);
    expect(enEquilibre(gl)).toBe(true);
  });

  it("fin de bail : dépôt et caution rendus (2 700 € + 5 400 €), valeur restante de l'aménagement sortie", () => {
    const bail = donnerConge(bailAtelier("petite"), moisJeu(23), 1);
    expect(bail.moisFin).toBe(24);
    const e = entreprise(bail, 10_000_000);
    const r = cloturer(e, 24);
    const ids = r.ecritures.map((x) => x.id);
    expect(ids).toContain("bail_restitution_24_ent_entree_w1");
    expect(ids).toContain("sortie_amenagement_24_ent_entree_w1");
    const gl = r.ecritures.reduce(enregistrer, planComptableV1());
    // la restitution rend 810 000 à la banque ; loyer + charges en sortent
    expect(soldeCompte(gl, "512")).toBe(810_000 - 90_000 - 15_000);
    // valeur restante : 400 000 − 80 000 d'amortissement cumulé (24 mois) = 320 000 en charge exceptionnelle
    expect(soldeCompte(gl, "675")).toBe(320_000);
    expect(enEquilibre(gl)).toBe(true);
    expect(r.entrepriseApres.ateliers).toHaveLength(0);
  });
});

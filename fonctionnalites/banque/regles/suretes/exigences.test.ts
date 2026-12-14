import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { ContexteSuretes, LettreNote } from "../types.js";
import {
  exigencesPourOffre,
  exigencesPourOffreAvecRegles,
  reglesExigencesV1,
  suretesBaisseTaux,
  suretesCout,
  suretesRetenues,
} from "./exigences.js";
import { reglesCovenantsDepuis, reglesSuretesDepuis } from "./regles.js";

const PARAMS = chargerParametresV1();
const R = { suretes: reglesSuretesDepuis(PARAMS), covenants: reglesCovenantsDepuis(PARAMS) };

type Saisie = {
  profil?: ContexteSuretes["profil"];
  objet?: ContexteSuretes["objet"];
  montant?: number;
  dureeMois?: number;
  lettre?: LettreNote;
  valeurStocks?: number;
  valeurMateriel?: number;
  valeurLocauxPossedes?: number;
};

function ctx(p: Saisie = {}): ContexteSuretes {
  return {
    profil: p.profil ?? "banque",
    objet: p.objet ?? "equipement",
    montant: centimes(p.montant ?? 3_000_000),
    dureeMois: p.dureeMois ?? 48,
    note: { lettre: p.lettre ?? "B", score: 70, facteurs: [] },
    valeurStocks: centimes(p.valeurStocks ?? 0),
    valeurMateriel: centimes(p.valeurMateriel ?? 0),
    valeurLocauxPossedes: centimes(p.valeurLocauxPossedes ?? 0),
  };
}

const trouver = (e: ReturnType<typeof exigencesPourOffre>, type: string) => e.suretes.find((s) => s.type === type);

describe("exigencesPourOffre", () => {
  it("utilise les paramètres V1 (même résultat que les règles passées explicitement)", () => {
    const c = ctx({ lettre: "C" });
    expect(exigencesPourOffre(c)).toEqual(exigencesPourOffreAvecRegles(c, reglesExigencesV1()));
    expect(exigencesPourOffre(c)).toEqual(exigencesPourOffreAvecRegles(c, R));
  });

  it("montant nul : rien", () => {
    expect(exigencesPourOffreAvecRegles(ctx({ montant: 0 }), R)).toEqual({ suretes: [], covenants: [] });
  });

  it("prêt immobilier : hypothèque obligatoire sur tout le montant, frais d'acte de 1 %", () => {
    const e = exigencesPourOffreAvecRegles(ctx({ objet: "immobilier", montant: 20_000_000, dureeMois: 180 }), R);
    const h = trouver(e, "hypotheque");
    expect(h).toEqual({ type: "hypotheque", obligatoire: true, baisseTaux: 0, montantCouvert: 20_000_000, cout: 200_000 });
    expect(trouver(e, "garantie_publique")).toBeUndefined();
  });

  it("la même sûreté facultative baisse bien plus le taux d'une note faible (défaillance plus forte)", () => {
    const gp = (lettre: "B" | "C") =>
      trouver(exigencesPourOffreAvecRegles(ctx({ lettre, montant: 1_000_000 }), R), "garantie_publique")!;
    expect(gp("B").obligatoire).toBe(false);
    expect(gp("C").obligatoire).toBe(false);
    expect(gp("C").baisseTaux).toBeGreaterThan(4 * gp("B").baisseTaux);
  });

  it("petit prêt d'équipement d'une banque à une entreprise notée A : tout est au choix, pas de covenant", () => {
    const e = exigencesPourOffreAvecRegles(ctx({ lettre: "A", montant: 1_000_000 }), R);
    expect(e.suretes.every((s) => !s.obligatoire)).toBe(true);
    const gage = trouver(e, "nantissement_materiel")!;
    expect(gage.montantCouvert).toBe(1_000_000);
    // baisse = défaillance (A) × perte sans garantie × part effacée (matériel revendu à 50 %)
    const primeA = R.suretes.risque.defaut.A * R.suretes.risque.perteSansGarantie;
    expect(gage.baisseTaux).toBeCloseTo(primeA * 0.5, 5);
    expect(trouver(e, "caution_dirigeant")!.baisseTaux).toBeCloseTo(primeA * 0.25, 5); // couvre la moitié, payée à 50 %
    expect(e.covenants).toEqual([]);
  });

  it("prêt d'équipement au-dessus du seuil : gage du matériel financé obligatoire", () => {
    const e = exigencesPourOffreAvecRegles(ctx({ lettre: "A", montant: 3_000_000 }), R);
    expect(trouver(e, "nantissement_materiel")!.obligatoire).toBe(true);
    expect(trouver(e, "nantissement_materiel")!.cout).toBe(25_000);
  });

  it("fonds, trésorerie, note C : gage des stocks et caution imposés, covenants complets", () => {
    const e = exigencesPourOffreAvecRegles(
      ctx({ profil: "fonds", objet: "tresorerie", lettre: "C", montant: 2_500_000, dureeMois: 24, valeurStocks: 2_000_000, valeurMateriel: 1_000_000 }),
      R,
    );
    expect(trouver(e, "gage_stocks")).toMatchObject({ obligatoire: true, montantCouvert: 1_000_000 });
    expect(trouver(e, "nantissement_fonds")).toMatchObject({ obligatoire: true, montantCouvert: 700_000 });
    expect(trouver(e, "caution_dirigeant")).toMatchObject({ obligatoire: true, montantCouvert: 1_250_000 });
    expect(trouver(e, "garantie_publique")).toBeUndefined(); // jamais pour un fonds
    expect(e.covenants).toEqual([
      { type: "dette_sur_fonds_propres_max", seuil: 3 },
      { type: "dette_sur_ebe_max", seuil: 5 },
      { type: "tresorerie_min", seuil: 250_000 },
    ]);
  });

  it("sans stock, pas de gage des stocks", () => {
    const e = exigencesPourOffreAvecRegles(ctx({ objet: "tresorerie", lettre: "D", valeurStocks: 0 }), R);
    expect(trouver(e, "gage_stocks")).toBeUndefined();
  });

  it("caution bornée aux moyens du dirigeant (C. civ. art. 2300)", () => {
    const e = exigencesPourOffreAvecRegles(ctx({ lettre: "C", montant: 30_000_000, objet: "equipement" }), R);
    expect(trouver(e, "caution_dirigeant")!.montantCouvert).toBe(5_000_000);
  });

  it("garantie publique : banque seulement, notes B à D, obligatoire en D, avec commission", () => {
    expect(trouver(exigencesPourOffreAvecRegles(ctx({ lettre: "A" }), R), "garantie_publique")).toBeUndefined();
    expect(trouver(exigencesPourOffreAvecRegles(ctx({ lettre: "E" }), R), "garantie_publique")).toBeUndefined();
    const b = trouver(exigencesPourOffreAvecRegles(ctx({ lettre: "B" }), R), "garantie_publique")!;
    expect(b.obligatoire).toBe(false);
    // 3 000 000 × 50 % = 1 500 000 garantis ; commission 0,8 % × (48 + 1) / 24 = 24 500
    expect(b.montantCouvert).toBe(1_500_000);
    expect(b.cout).toBe(24_500);
    expect(trouver(exigencesPourOffreAvecRegles(ctx({ lettre: "D" }), R), "garantie_publique")!.obligatoire).toBe(true);
  });

  it("hypothèque facultative sur un local déjà possédé, pour un gros prêt non immobilier", () => {
    const e = exigencesPourOffreAvecRegles(ctx({ lettre: "C", valeurLocauxPossedes: 1_000_000 }), R);
    expect(trouver(e, "hypotheque")).toMatchObject({ obligatoire: false, montantCouvert: 1_000_000, cout: 10_000 });
  });

  it("toujours : montants entiers, bornés par le prêt, obligatoires en premier", () => {
    for (const profil of ["banque", "fonds"] as const)
      for (const objet of ["tresorerie", "equipement", "immobilier"] as const)
        for (const lettre of ["A", "B", "C", "D", "E"] as const) {
          const e = exigencesPourOffreAvecRegles(
            ctx({ profil, objet, lettre, montant: 4_321_099, valeurStocks: 9_999_999, valeurMateriel: 777_777, valeurLocauxPossedes: 5_000_000 }),
            R,
          );
          let vuFacultative = false;
          for (const s of e.suretes) {
            expect(Number.isInteger(s.montantCouvert) && s.montantCouvert > 0 && s.montantCouvert <= 4_321_099).toBe(true);
            expect(Number.isInteger(s.cout) && s.cout >= 0).toBe(true);
            if (!s.obligatoire) vuFacultative = true;
            else expect(vuFacultative).toBe(false);
            if (s.obligatoire) expect(s.baisseTaux).toBe(0);
          }
          expect(new Set(e.suretes.map((s) => s.type)).size).toBe(e.suretes.length);
        }
  });
});

describe("aides pour les offres", () => {
  const e = exigencesPourOffreAvecRegles(ctx({ lettre: "B", montant: 3_000_000 }), R);

  it("retient les obligatoires et les facultatives cochées", () => {
    const types = suretesRetenues(e.suretes, ["caution_dirigeant"]).map((s) => s.type);
    expect(types).toContain("nantissement_materiel");
    expect(types).toContain("caution_dirigeant");
    expect(types).not.toContain("garantie_publique");
  });

  it("additionne les baisses de taux et les coûts des sûretés retenues", () => {
    expect(suretesBaisseTaux(e.suretes, [])).toBe(0);
    const b = (t: string) => e.suretes.find((x) => x.type === t)!.baisseTaux;
    expect(suretesBaisseTaux(e.suretes, ["caution_dirigeant", "garantie_publique"])).toBeCloseTo(b("caution_dirigeant") + b("garantie_publique"), 6);
    expect(suretesCout(e.suretes, [])).toBe(25_000);
    expect(suretesCout(e.suretes, ["garantie_publique"])).toBe(25_000 + 24_500);
  });
});

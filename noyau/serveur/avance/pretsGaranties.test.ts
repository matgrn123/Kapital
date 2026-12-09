import { chargerParametresV1, type Parametres } from "@kapital/content";
import {
  centimes,
  configTempsDepuis,
  debutDuMoisMs,
  idEntreprise,
  idPret,
  indexDuMois,
  moisJeu,
  pasAbsoluDepuisPosition,
  type Entreprise,
} from "@kapital/engine";
import { describe, expect, it } from "vitest";
import { avancerMondeJusquA } from "./orchestrateur.js";
import type { ResultatLotAEnregistrer } from "./port.js";
import { StockageMemoire } from "./stockageMemoire.js";
import { atelierDepuisLigne, chargeUtileDepuisLot, garantiesJson, type LigneWorkshop } from "./stockageSupabase.js";

// Fusion B + D : la boucle du monde vérifie les covenants à chaque fin de mois (base lue dans le
// grand livre du stockage), prononce la déchéance au deuxième mois de manquement et appelle les
// sûretés ; le lot transmet constats et appels à la base (migration 0050).

const PARAMS: Parametres = (() => {
  const p = chargerParametresV1();
  return { ...p, temps_minutes_reelles_par_pas: { ...p["temps_minutes_reelles_par_pas"]!, valeur: 60 } };
})();
const CONFIG = configTempsDepuis(PARAMS);
const M0 = indexDuMois(2026, 11);

/** Société sans activité, avec 2 000 € en caisse et un prêt qui exige 10 000 € de trésorerie. */
function societe(): Entreprise {
  return {
    id: idEntreprise("g"),
    nom: "Atelier g",
    gamme: "milieu",
    etape: 1,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(200_000),
    stocksMatiere: [],
    stocksFinis: [],
    salaries: [],
    ateliers: [],
    marque: { notoriete: 50, desirabilite: 50 },
    prets: [
      {
        id: idPret("g_p1"),
        capitalInitial: centimes(1_000_000),
        capitalRestant: centimes(1_000_000),
        tauxAnnuel: 0.06,
        dureeTotaleMois: 48,
        objet: "tresorerie",
        moisDebut: moisJeu(M0 - 1),
        covenants: [{ type: "tresorerie_min", seuil: 1_000_000 }],
        suretes: [
          { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(400_000), cout: centimes(0) },
        ],
      },
    ],
    catalogue: [],
  };
}

class StockageQuiGardeLesLots extends StockageMemoire {
  readonly lots: ResultatLotAEnregistrer[] = [];
  override async appliquerPas(companyId: string, pasAttendu: number, nbPas: number, lot: ResultatLotAEnregistrer) {
    await super.appliquerPas(companyId, pasAttendu, nbPas, lot);
    this.lots.push(lot);
  }
}

describe("avancerMondeJusquA — covenants et appel des sûretés (fusion B + D)", () => {
  it("avertissement le premier mois, déchéance et caution appelée le deuxième", async () => {
    const s = new StockageQuiGardeLesLots({ id: "monde1", moisCourant: M0, debutReelMs: 0 });
    s.ajouterEntreprise(societe(), pasAbsoluDepuisPosition(CONFIG, M0, 0));

    await avancerMondeJusquA(s, PARAMS, debutDuMoisMs(M0 + 1) + 60_000);
    let pret = s.entreprises.get("g")!.entreprise.prets[0]!;
    expect(pret.manquementsCovenants).toBe(1);
    const lot1 = s.lots.find((l) => l.garantiesPrets)!;
    expect(lot1.garantiesPrets!.constatsCovenants[0]).toMatchObject({ pretId: "g_p1", consequence: "avertissement" });
    expect(lot1.evenementsPrets!.map((e) => e.type)).toContain("covenant_avertissement");

    await avancerMondeJusquA(s, PARAMS, debutDuMoisMs(M0 + 2) + 60_000);
    const e = s.entreprises.get("g")!.entreprise;
    pret = e.prets[0]!;
    expect(pret.dechuAuMois).toBe(M0 + 1);
    const lot2 = s.lots.filter((l) => l.garantiesPrets).at(-1)!;
    expect(lot2.garantiesPrets!.appelsSuretes).toEqual([
      expect.objectContaining({ pretId: "g_p1", type: "caution_dirigeant", montantImpute: 400_000 }),
    ]);
    // Le prêteur a pris toute la trésorerie (jamais sous zéro), la caution a payé 4 000 €.
    expect(e.tresorerie).toBe(0);
    // Reste dû = créance exigée − trésorerie prise − caution : il reste une dette, prêt en défaut.
    expect(pret.capitalRestant).toBeGreaterThan(0);
    expect(pret.capitalRestant).toBeLessThan(pret.montantExige! - 400_000);
    expect(e.statut).toBe("en_difficulte");
    const ids = s.ecrituresDe("g").map((x) => x.id);
    expect(ids).toContain(`pret_decheance_${M0 + 1}_g_p1`);
    expect(ids).toContain(`pret_prelevement_${M0 + 1}_g_p1`);
    expect(ids.some((i) => i.startsWith(`appel_${M0 + 1}_g_p1`))).toBe(true);

    // La charge utile porte constats, appels et compteur de manquements pour la base.
    const charge = chargeUtileDepuisLot(lot2);
    expect(charge.suretes_appels).toEqual([
      expect.objectContaining({ loan_id: "g_p1", type: "caution_dirigeant", montant_impute_centimes: 400_000 }),
    ]);
    expect(charge.covenants_constats?.[0]).toMatchObject({ loan_id: "g_p1", consequence: "exigible", manquements_consecutifs: 2 });
    expect(charge.prets[0]).toMatchObject({ id: "g_p1", manquements_covenants: 2, mois_jeu_decheance: M0 + 1 });
  });
});

describe("stockage Supabase : garanties (migration 0050)", () => {
  it("locaux et boutiques changés par l'appel des sûretés", () => {
    const j = garantiesJson({
      constatsCovenants: [],
      appelsSuretes: [],
      changementsLocaux: [
        {
          atelierId: "w1",
          devientLoue: { loyerMensuel: centimes(120_000), chargesMensuelles: centimes(10_000), moisSignature: moisJeu(40) },
          loyerMaterielAjoute: centimes(5_000),
        },
      ],
      changementsPointsDeVente: [{ pointDeVenteId: "pdv1", loyerAjoute: centimes(3_000) }],
    });
    expect(j).toEqual({
      locaux_garanties: [
        {
          id: "w1",
          loyer_materiel_ajoute_centimes: 5_000,
          devient_loue: { loyer_mensuel_centimes: 120_000, charges_mensuelles_centimes: 10_000, mois_signature: 40 },
        },
      ],
      points_de_vente_garanties: [{ id: "pdv1", loyer_ajoute_centimes: 3_000 }],
    });
  });

  it("le loyer du matériel reloué s'ajoute au local, acheté ou loué", () => {
    const base: LigneWorkshop = {
      id: "w1",
      surface_m2: 80,
      loyer_mensuel_centimes: 100_000,
      placed_modules: [],
      depot_garantie_centimes: 0,
      charges_mensuelles_centimes: 0,
      mois_signature: 10,
      mois_fin: null,
      mode_detention: "bail",
      prix_achat_centimes: 0,
      apport_centimes: 0,
      mois_achat: null,
      duree_amortissement_mois: null,
      loyer_materiel_centimes: 5_000,
    };
    const materiel = { valeurBrute: centimes(0), amortissementsCumules: centimes(0) };
    expect(atelierDepuisLigne(base, [], materiel).loyerMensuel).toBe(105_000);
    expect(
      atelierDepuisLigne({ ...base, mode_detention: "achat", prix_achat_centimes: 8_000_000, mois_achat: 5, duree_amortissement_mois: 240 }, [], materiel)
        .loyerMensuel,
    ).toBe(5_000);
    expect(atelierDepuisLigne({ ...base, loyer_materiel_centimes: undefined }, [], materiel).loyerMensuel).toBe(100_000);
  });
});

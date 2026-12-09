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

// Chantier B (banque) : une société à court de trésorerie ne paie plus ses échéances. Le lot qui
// clôt le mois transmet à la base l'échéancier recalculé et l'événement ; après trois impayés, le
// prêt est déchu et la société passe en difficulté.

const PARAMS: Parametres = (() => {
  const p = chargerParametresV1();
  return { ...p, temps_minutes_reelles_par_pas: { ...p["temps_minutes_reelles_par_pas"]!, valeur: 60 } };
})();
const CONFIG = configTempsDepuis(PARAMS);
const M0 = indexDuMois(2026, 11);

/** Société sans activité, à découvert profond, avec un prêt signé en octobre. */
function societe(): Entreprise {
  return {
    id: idEntreprise("a"),
    nom: "Atelier a",
    gamme: "milieu",
    etape: 1,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(-2_000_000),
    stocksMatiere: [],
    stocksFinis: [],
    salaries: [],
    ateliers: [],
    marque: { notoriete: 50, desirabilite: 50 },
    prets: [
      {
        id: idPret("a_p1"),
        capitalInitial: centimes(1_000_000),
        capitalRestant: centimes(1_000_000),
        tauxAnnuel: 0.06,
        dureeTotaleMois: 24,
        objet: "equipement",
        moisDebut: moisJeu(M0 - 1),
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

describe("avancerMondeJusquA — incidents de paiement des prêts (chantier B)", () => {
  it("trois fins de mois à découvert profond : deux impayés, puis la déchéance du terme", async () => {
    const s = new StockageQuiGardeLesLots({ id: "monde1", moisCourant: M0, debutReelMs: 0 });
    s.ajouterEntreprise(societe(), pasAbsoluDepuisPosition(CONFIG, M0, 0));

    await avancerMondeJusquA(s, PARAMS, debutDuMoisMs(M0 + 1) + 60_000);
    let pret = s.entreprises.get("a")!.entreprise.prets[0]!;
    expect(pret.incidents).toBe(1);
    expect(pret.capitalRestant).toBe(1_000_000 + 5_000); // intérêts du mois capitalisés (0,5 %)
    const lotCloture = s.lots.find((l) => (l.echeanciersModifies ?? []).length > 0)!;
    expect(lotCloture.echeanciersModifies![0]).toMatchObject({
      pretId: "a_p1",
      depuisNumero: 2,
      numeroMarque: 1,
      statutMarque: "impayee",
    });
    expect(lotCloture.evenementsPrets!.map((e) => e.type)).toEqual(["impaye"]);
    expect(lotCloture.echeancesPayees).toEqual([]);

    await avancerMondeJusquA(s, PARAMS, debutDuMoisMs(M0 + 3) + 60_000);
    const e = s.entreprises.get("a")!.entreprise;
    pret = e.prets[0]!;
    expect(pret.dechuAuMois).toBe(M0 + 2);
    // Trésorerie à découvert : rien n'est prélevé, toute la créance exigée reste due (prêt en défaut).
    expect(pret.capitalRestant).toBe(pret.montantExige);
    expect(pret.capitalRestant).toBeGreaterThan(1_000_000);
    expect(e.statut).toBe("en_difficulte");
    const ids = s.ecrituresDe("a").map((x) => x.id);
    expect(ids).toContain(`pret_impaye_${M0}_a_p1`);
    expect(ids).toContain(`pret_impaye_${M0 + 1}_a_p1`);
    expect(ids).toContain(`pret_decheance_${M0 + 2}_a_p1`);
    // Le mois suivant la déchéance : plus aucune écriture sur ce prêt.
    expect(ids.filter((i) => i.endsWith(`${M0 + 3}_a_p1`))).toHaveLength(0);
  });
});

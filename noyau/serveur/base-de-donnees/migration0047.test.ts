import { readFileSync } from "node:fs";
import { centimes, idEntreprise, idPret, moisJeu, type Entreprise, type Pret } from "@kapital/engine";
import { describe, expect, it } from "vitest";
import type { ResultatLotAEnregistrer } from "../avance/port.js";
import { chargeUtileDepuisLot } from "../avance/stockageSupabase.js";

/**
 * Contrôle statique (la base n'est pas exécutée en test) de la migration 0047 (banque, chantier B :
 * remboursement anticipé, report, incidents). Le chantier a aussi joué la migration complète
 * (0001 à 0047) et un scénario de bout en bout sur un Postgres en mémoire, hors dépôt.
 */
const dossier = new URL("../../../supabase/migrations/", import.meta.url);
const lire = (nom: string) => readFileSync(new URL(nom, dossier), "utf8");
const sansCommentaires = (sql: string) =>
  sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
const espaces = (s: string) => s.replace(/\s+/g, " ").trim();

const code = sansCommentaires(lire("0047_banque_remboursement.sql"));

function fonction(source: string, nom: string): string {
  const debut = source.indexOf(`create or replace function public.${nom}(`);
  expect(debut).toBeGreaterThanOrEqual(0);
  return source.slice(debut, source.indexOf("$$;", debut));
}

describe("migration 0047 : remboursement anticipé, report, incidents de paiement", () => {
  it("ajoute aux prêts l'échéancier en cours, les compteurs, la déchéance et la version", () => {
    for (const col of [
      "version integer not null default 0",
      "capital_base_centimes bigint",
      "mois_jeu_base integer",
      "duree_base_mois integer",
      "premier_numero_base integer",
      "incidents integer not null default 0",
      "echeances_a_l_heure integer not null default 0",
      "reports_accordes integer not null default 0",
      "mois_jeu_decheance integer",
      "montant_exige_centimes bigint",
    ]) {
      expect(code).toContain(`alter table public.loans add column if not exists ${col};`);
    }
    expect(espaces(code)).toContain("check (statut in ('a_venir', 'payee', 'reportee', 'impayee'))");
  });

  it("evenements_prets : lecture par le propriétaire, écriture serveur uniquement (comme 0017)", () => {
    const e = espaces(code);
    expect(e).toContain("create table if not exists public.evenements_prets");
    expect(e).toContain("unique (company_id, cle)");
    expect(e).toContain("alter table public.evenements_prets enable row level security;");
    expect(e).toContain('create policy "evenements_prets_select_own" on public.evenements_prets for select');
    expect(e).not.toMatch(/on public\.evenements_prets for (insert|update|delete)/);
    expect(e).toContain("revoke insert, update, delete on public.evenements_prets from anon, authenticated;");
  });

  it("les fonctions sont réservées au serveur", () => {
    const e = espaces(code);
    for (const signature of [
      "remplacer_echeancier_pret(uuid, jsonb)",
      "appliquer_prets_du_lot(uuid, jsonb)",
      "appliquer_operation_pret(uuid, uuid, integer, bigint, jsonb)",
      "appliquer_pas_entreprise(uuid, integer, jsonb, integer)",
    ]) {
      expect(e).toContain(`revoke all on function public.${signature} from public, anon, authenticated;`);
      expect(e).toContain(`grant execute on function public.${signature} to service_role;`);
    }
  });

  it("un lot calculé avant une action du joueur est refusé en entier (KP409, recalculé ensuite)", () => {
    const f = espaces(fonction(code, "appliquer_prets_du_lot"));
    expect(f).toContain("where x.version is not null and l.version <> x.version");
    expect(f).toContain("using errcode = 'KP409'");
    expect(f).toContain("'pas_deja_traite:");
    expect(f).toContain("when x.mois_jeu_decheance is not null then 'defaut'");
    expect(f).toContain("on conflict (company_id, cle) do nothing");
  });

  it("une opération du joueur revérifie sous verrou version, capital, trésorerie et écriture", () => {
    const f = espaces(fonction(code, "appliquer_operation_pret"));
    expect(f).toContain("for update");
    expect(f).toContain("v_pret.version <> p_version_attendue or v_pret.capital_restant_centimes <> p_capital_avant");
    expect(f).toContain("v_type = 'remboursement_anticipe' and v_treso - v_sortie < 0");
    expect(f).toContain("v_pret.capital_restant_centimes - v_capital_apres <> v_mouvement_164");
    expect(f).toContain("version = v_nouvelle");
  });

  it("appliquer_pas_entreprise est celle de 0045, bloc des prêts remplacé par appliquer_prets_du_lot", () => {
    const avant = espaces(fonction(sansCommentaires(lire("0045_travaux_instantanes.sql")), "appliquer_pas_entreprise"));
    const apres = espaces(fonction(code, "appliquer_pas_entreprise"));
    const debutPrets = avant.indexOf("update public.loans l");
    const finPrets = avant.indexOf("if jsonb_typeof(v_etat->'marque')");
    expect(debutPrets).toBeGreaterThan(0);
    const attendu = `${avant.slice(0, debutPrets)}perform public.appliquer_prets_du_lot(p_company_id, v_etat); ${avant.slice(finPrets)}`;
    expect(apres).toBe(attendu);
  });

  it("rejouable et sans destruction de données", () => {
    expect(code).not.toMatch(/drop table|drop column|truncate|drop function/i);
    expect(code).toContain("set search_path = public");
    expect(code).toContain("create table if not exists public.evenements_prets");
  });
});

describe("charge utile du pas : état des prêts du chantier B", () => {
  const entreprise = (prets: Pret[]) =>
    ({
      id: idEntreprise("e"),
      stocksMatiere: [],
      stocksFinis: [],
      prets,
      marque: { notoriete: 0, desirabilite: 0 },
      statut: "active",
      etape: 0,
      tresorerie: centimes(0),
    }) as unknown as Entreprise;
  const lot = (prets: Pret[], extra: Partial<ResultatLotAEnregistrer> = {}): ResultatLotAEnregistrer => ({
    entreprise: entreprise(prets),
    ecritures: [],
    echeancesPayees: [],
    commandesMatiereLivrees: [],
    ordresFaconnierLivres: [],
    moisDecouvertConsecutifs: null,
    cumul: null,
    ...extra,
  });
  const base: Pret = {
    id: idPret("p"),
    objet: "equipement",
    capitalInitial: centimes(100_000),
    capitalRestant: centimes(80_000),
    tauxAnnuel: 0.05,
    dureeTotaleMois: 12,
    moisDebut: moisJeu(10),
  };

  it("un prêt d'avant le chantier B garde la charge utile d'avant (id + capital)", () => {
    const c = chargeUtileDepuisLot(lot([base]));
    expect(c.prets).toEqual([{ id: "p", capital_restant_centimes: 80_000 }]);
    expect(c).not.toHaveProperty("echeanciers_modifies");
    expect(c).not.toHaveProperty("evenements_prets");
  });

  it("transmet version, échéancier en cours, compteurs, déchéance, échéanciers et événements", () => {
    const pret: Pret = {
      ...base,
      version: 3,
      echeancierEnCours: { capital: centimes(81_000), moisDebut: moisJeu(14), dureeMois: 8, premierNumero: 6 },
      incidents: 1,
      echeancesALHeure: 0,
      reportsAccordes: 1,
    };
    const c = chargeUtileDepuisLot(
      lot([pret], {
        echeanciersModifies: [
          { pretId: "p", depuisNumero: 6, numeroMarque: 5, statutMarque: "impayee", lignes: [] },
        ],
        evenementsPrets: [{ cle: "k", pretId: "p", type: "impaye", mois: 14, detail: { penalite: 10 } }],
      }),
    );
    expect(c.prets).toEqual([
      {
        id: "p",
        capital_restant_centimes: 80_000,
        version: 3,
        capital_base_centimes: 81_000,
        mois_jeu_base: 14,
        duree_base_mois: 8,
        premier_numero_base: 6,
        incidents: 1,
        echeances_a_l_heure: 0,
        reports_accordes: 1,
      },
    ]);
    expect(c.echeanciers_modifies).toEqual([
      { loan_id: "p", depuis_numero: 6, numero_marque: 5, statut_marque: "impayee", lignes: [] },
    ]);
    expect(c.evenements_prets).toEqual([{ cle: "k", loan_id: "p", type: "impaye", mois_jeu: 14, detail: { penalite: 10 } }]);
  });
});

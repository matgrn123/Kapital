import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrôle statique (la base n'est pas exécutée en test) de la migration 0050 : fusion des
 * chantiers B et D de la banque (covenants et appel des sûretés à la fin du mois). La migration
 * complète (0001 à 0050) et un scénario de 13 vérifications ont aussi été joués sur un Postgres en
 * mémoire (PGlite), hors dépôt.
 */
const dossier = new URL("../../../supabase/migrations/", import.meta.url);
const lire = (nom: string) => readFileSync(new URL(nom, dossier), "utf8");
const sansCommentaires = (sql: string) =>
  sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
const espaces = (s: string) => s.replace(/\s+/g, " ").trim();

const code = espaces(sansCommentaires(lire("0050_banque_fin_de_mois_garanties.sql")));

function fonction(nom: string): string {
  const debut = code.indexOf(`create or replace function public.${nom}(`);
  expect(debut).toBeGreaterThanOrEqual(0);
  return code.slice(debut, code.indexOf("$$;", debut));
}

describe("migration 0050 : covenants et appel des sûretés en fin de mois", () => {
  it("ajoute le compteur de manquements et le loyer du matériel reloué", () => {
    expect(code).toContain("alter table public.loans add column if not exists manquements_covenants integer not null default 0;");
    expect(code).toContain("alter table public.workshops add column if not exists loyer_materiel_centimes bigint not null default 0;");
  });

  it("accepte les nouveaux événements de prêt, et eux seuls", () => {
    expect(code).toContain("alter table public.evenements_prets drop constraint if exists evenements_prets_type_check;");
    for (const t of ["decheance", "covenant_avertissement", "suretes_appelees"]) expect(code).toContain(`'${t}'`);
  });

  it("appliquer_prets_du_lot : soldé quand plus rien n'est dû, en défaut si la déchéance laisse une dette", () => {
    const f = fonction("appliquer_prets_du_lot");
    expect(f).toContain(
      "statut = case when x.capital_restant_centimes <= 0 then 'solde' when x.mois_jeu_decheance is not null then 'defaut' else l.statut end",
    );
    expect(f).toContain("manquements_covenants = coalesce(x.manquements_covenants, l.manquements_covenants)");
  });

  it("garde l'anti-écrasement et tout ce que faisait la version de 0047", () => {
    const f = fonction("appliquer_prets_du_lot");
    for (const morceau of [
      "using errcode = 'KP409'",
      "perform public.remplacer_echeancier_pret(p_company_id, v_modif)",
      "insert into public.evenements_prets",
      "on conflict (company_id, cle) do nothing",
      "set statut = 'payee'",
    ]) {
      expect(f).toContain(morceau);
    }
  });

  it("enregistre constats et appels sans doublon, seulement pour les prêts de la société", () => {
    const f = fonction("appliquer_prets_du_lot");
    expect(f).toContain("insert into public.loan_covenant_constats");
    expect(f).toContain("insert into public.loan_suretes_appels");
    expect(f.match(/on conflict \(loan_id, mois_jeu, type\) do nothing/g)).toHaveLength(2);
    expect(f.match(/l\.company_id = p_company_id/g)!.length).toBeGreaterThanOrEqual(5);
  });

  it("applique les locaux et boutiques changés par l'appel, dans la société seulement", () => {
    const f = fonction("appliquer_prets_du_lot");
    expect(f).toContain("v_etat->'locaux_garanties'");
    expect(f).toContain("where w.id = x.id and w.company_id = p_company_id");
    expect(f).toContain("v_etat->'points_de_vente_garanties'");
    expect(f).toContain("where p.id = x.id and p.company_id = p_company_id");
  });

  it("réservée au serveur", () => {
    expect(code).toContain("revoke all on function public.appliquer_prets_du_lot(uuid, jsonb) from public, anon, authenticated;");
    expect(code).toContain("grant execute on function public.appliquer_prets_du_lot(uuid, jsonb) to service_role;");
    expect(fonction("appliquer_prets_du_lot")).toContain("security definer set search_path = public");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Contrôle statique de la migration 0051 (affichage urbain) : colonnes seulement. */
const sql = readFileSync(new URL("../../../supabase/migrations/0051_affichage_urbain.sql", import.meta.url), "utf8");

describe("migration 0051 : détail et effet des campagnes d'affichage", () => {
  it("ajoute les colonnes sans toucher aux fonctions", () => {
    for (const col of ["details jsonb", "mois_effet integer", "effet_reserve jsonb"]) {
      expect(sql).toContain(`add column if not exists ${col}`);
    }
    expect(sql).not.toContain("create or replace function");
  });

  it("indexe le mois où la campagne agit", () => {
    expect(sql).toContain("on public.marketing_actions(company_id, mois_effet)");
  });
});

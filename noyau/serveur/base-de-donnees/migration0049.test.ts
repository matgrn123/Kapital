import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Contrôle statique de la migration 0049 (cohérence des campagnes) : colonnes seulement. */
const sql = readFileSync(new URL("../../../supabase/migrations/0049_coherence_campagnes.sql", import.meta.url), "utf8");

describe("migration 0049 : message, cohérence et scandale des campagnes", () => {
  it("ajoute les colonnes sans toucher aux fonctions", () => {
    for (const col of ["message text", "coherence numeric", "mois_jeu integer", "mois_scandale integer"]) {
      expect(sql).toContain(`add column if not exists ${col}`);
    }
    expect(sql).not.toContain("create or replace function");
  });

  it("n'accepte que les quatre messages du moteur et une cohérence entre 0 et 1", () => {
    expect(sql).toContain("check (message is null or message in ('tendance', 'prix_bas', 'luxe', 'ecolo'))");
    expect(sql).toContain("check (coherence is null or (coherence >= 0 and coherence <= 1))");
  });
});

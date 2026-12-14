import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 0052 : tables de l'analyse financière. Vérifie par lecture du SQL que chaque table est
// protégée (RLS) et que le budget IA ne s'écrit que côté serveur.
const sql = readFileSync(new URL("../../../supabase/migrations/0052_analyse_financiere.sql", import.meta.url), "utf8");
const tables = ["af_societes", "af_documents", "af_chiffres", "af_analyses_texte", "af_usage_ia", "af_reglages", "af_cours"];

describe("migration 0052 : analyse financière", () => {
  it.each(tables)("%s est créée et protégée par RLS", (t) => {
    expect(sql).toContain(`create table if not exists public.${t}`);
    expect(sql).toMatch(new RegExp(`'${t}'`));
  });
  it("toute table porte un user_id lié à l'utilisateur", () => {
    expect((sql.match(/user_id uuid (not null |primary key )?references auth\.users/g) ?? []).length).toBe(tables.length);
  });
  it("le budget et le cache IA n'ont pas de politique d'écriture côté navigateur", () => {
    const ecriture = /foreach t in array array\[([^\]]*)\]\s*loop\s*execute format\('drop policy if exists %I on public\.%I', t \|\| '_insert_own'/.exec(sql);
    expect(ecriture?.[1]).toBeDefined();
    expect(ecriture![1]).not.toContain("af_usage_ia");
    expect(ecriture![1]).not.toContain("af_analyses_texte");
  });
  it("le bucket de fichiers est privé", () => {
    expect(sql).toMatch(/'analyse-financiere', 'analyse-financiere', false/);
  });
  it("aucun lien avec les tables du jeu", () => {
    expect(sql).not.toMatch(/public\.(companies|ledger_entries|worlds|profiles)/);
  });
});

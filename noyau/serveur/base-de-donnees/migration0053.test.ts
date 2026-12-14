import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 0053 : notes par société de l'analyse financière. Vérifie par lecture du SQL.
const sql = readFileSync(new URL("../../../supabase/migrations/0053_analyse_financiere_notes.sql", import.meta.url), "utf8");

describe("migration 0053 : notes de l'analyse financière", () => {
  it("crée la table liée à l'utilisateur et à la société", () => {
    expect(sql).toContain("create table if not exists public.af_notes_societe");
    expect(sql).toMatch(/user_id uuid not null references auth\.users\(id\) on delete cascade/);
    expect(sql).toMatch(/societe_id uuid not null references public\.af_societes\(id\) on delete cascade/);
    expect(sql).toMatch(/unique \(societe_id\)/);
  });
  it("active la RLS avec une politique par opération, limitée à son propriétaire", () => {
    expect(sql).toContain("alter table public.af_notes_societe enable row level security");
    for (const op of ["select", "insert", "update", "delete"]) expect(sql).toContain(`af_notes_societe_${op}_own`);
    expect(sql).not.toMatch(/using \(true\)|with check \(true\)/);
  });
  it("ne touche à aucune table du jeu", () => {
    expect(sql).not.toMatch(/public\.(companies|ledger_entries|worlds|profiles)/);
  });
});

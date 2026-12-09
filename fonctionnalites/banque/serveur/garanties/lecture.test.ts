import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DESCRIPTION_COVENANTS, enEquilibre, ORDRE_APPEL_SURETES, soldeCompte } from "@kapital/engine";
import type { LigneLedger } from "../../../autres/tableau-de-bord/serveur/indicateurs.js";
import { grandLivrePourGaranties } from "./lecture.js";

const l = (ecriture_id: string, compte: string, sens: "debit" | "credit", montant_centimes: number): LigneLedger => ({
  ecriture_id,
  mois_jeu: 10,
  libelle: ecriture_id,
  compte,
  sens,
  montant_centimes,
});

describe("grandLivrePourGaranties", () => {
  it("reconstruit le grand livre, comptes de l'appel des sûretés et comptes inconnus compris", () => {
    const gl = grandLivrePourGaranties([
      l("a", "512", "debit", 1000), l("a", "101", "credit", 1000),
      l("b", "164", "debit", 300), l("b", "455", "credit", 300),
      l("c", "6688", "debit", 50), l("c", "512", "credit", 50),
    ]);
    expect(soldeCompte(gl, "455")).toBe(300);
    expect(gl.comptes["6688"]?.type).toBe("charges");
    expect(enEquilibre(gl)).toBe(true);
  });
});

/** Contrôle statique (la base n'est pas exécutée en test) de la migration 0049. */
describe("migration 0049 : constats de covenants et appels de sûretés", () => {
  const sql = readFileSync(
    new URL("../../../../supabase/migrations/0049_banque_garanties.sql", import.meta.url),
    "utf8",
  );

  it("les types acceptés sont exactement ceux du moteur", () => {
    const suretes = ORDRE_APPEL_SURETES.map((t) => `'${t}'`);
    for (const t of suretes) expect(sql).toContain(t);
    for (const t of Object.keys(DESCRIPTION_COVENANTS)) expect(sql).toContain(`'${t}'`);
    expect(sql).toContain("statut in ('respecte', 'proche', 'manque')");
    expect(sql).toContain("consequence in ('aucune', 'avertissement', 'exigible')");
  });

  it("lecture par le propriétaire, écriture par le serveur seulement", () => {
    for (const table of ["loan_covenant_constats", "loan_suretes_appels"]) {
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
      expect(sql).toContain(`on public.${table} for select`);
      expect(sql).toContain(`revoke insert, update, delete on public.${table} from anon, authenticated;`);
      expect(sql).not.toMatch(new RegExp(`on public\\.${table} for (insert|update|delete)`));
    }
  });

  it("est rejouable et ne détruit rien", () => {
    expect(sql).not.toMatch(/drop table|delete from|truncate|drop column/i);
    expect(sql).toMatch(/create table if not exists public\.loan_covenant_constats/);
    expect(sql).toMatch(/create table if not exists public\.loan_suretes_appels/);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("../../../supabase/migrations/0054_transport_douane.sql", import.meta.url), "utf8");

describe("migration 0054 : transport et douane", () => {
  it("ajoute le mode de transport et le régime douanier", () => {
    expect(sql).toContain("mode_transport");
    expect(sql).toContain("regime_douane");
  });
  it("la Chine paie les droits ; le Bangladesh, le Pakistan et la Turquie non", () => {
    expect(sql).toMatch(/regime_douane = 'standard' where id = 'fac_cn'/);
    expect(sql).toMatch(/'accord' where id in \('fac_bd', 'fac_pk'\)/);
    expect(sql).toMatch(/'camion', regime_douane = 'accord' where id = 'fac_tr'/);
  });
});

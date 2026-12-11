import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Contrôle statique de la migration 0052 (gamme V1 : t-shirt, sweat, maillot). */
const sql = readFileSync(new URL("../../../supabase/migrations/0052_gamme_v1.sql", import.meta.url), "utf8");

describe("migration 0052 : gamme V1", () => {
  it("crée le sweat et le maillot avec leurs matières", () => {
    expect(sql).toContain("('prod_sweat', 'sweat_capuche'");
    expect(sql).toContain("('prod_maillot', 'maillot_bain'");
    expect(sql).toContain("('mat_molleton', 'molleton'");
    expect(sql).toContain("('mat_tissu_maillot', 'tissu_maillot'");
  });

  it("retire chemise et sac : produits inactifs, plus aucun catalogue ne les vend", () => {
    expect(sql).toContain("add column if not exists actif boolean not null default true");
    expect(sql).toContain("update public.products set actif = false where id in ('prod_chemise', 'prod_sac_toile')");
    expect(sql).toContain("delete from public.company_products\nwhere product_id in ('prod_chemise', 'prod_sac_toile')");
  });

  it("les PNJ passent à sweat et maillot avant que les catalogues soient vidés", () => {
    const pnj = sql.indexOf("set product_id = 'prod_sweat'");
    const vidage = sql.indexOf("delete from public.company_products");
    expect(pnj).toBeGreaterThan(0);
    expect(sql.indexOf("set product_id = 'prod_maillot'")).toBeGreaterThan(0);
    expect(vidage).toBeGreaterThan(pnj);
    expect(sql).toContain("c.owner_profile_id is null");
  });

  it("ne touche à aucune fonction ni au stock des joueurs", () => {
    expect(sql).not.toContain("create or replace function");
    expect(sql).not.toMatch(/delete from public\.product_stock/);
  });
});

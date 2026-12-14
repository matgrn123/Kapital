import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Contrôle statique de la migration 0053 (producteurs de la gamme V1). */
const sql = readFileSync(new URL("../../../supabase/migrations/0053_producteurs_v1.sql", import.meta.url), "utf8");

describe("migration 0053 : producteurs V1", () => {
  it("crée les 4 nouveaux producteurs, tous fictifs, dans de vrais pays", () => {
    for (const pays of ["Bangladesh", "Pakistan", "Chine", "Italie"]) expect(sql).toContain(`'${pays}'`);
    expect(sql).toContain("('fac_bd',");
    expect(sql).toContain("('fac_it',");
  });

  it("chaque vêtement a 2 ou 3 producteurs au catalogue", () => {
    const lignes = [...sql.matchAll(/\('(fac_[a-z]+)', '(prod_[a-z]+)', (\d+), (\d+)\)/g)];
    const parProduit = new Map<string, number>();
    for (const [, , produit] of lignes) parProduit.set(produit!, (parProduit.get(produit!) ?? 0) + 1);
    expect([...parProduit.keys()].sort()).toEqual(["prod_maillot", "prod_sweat", "prod_tshirt"]);
    for (const n of parProduit.values()) expect(n === 2 || n === 3).toBe(true);
  });

  it("délais de départ courts : de 10 à 30 minutes, jamais plus", () => {
    const heures = [...sql.matchAll(/delai_heures = (\d+\.\d+)/g)].map((m) => Number(m[1]));
    const insertions = [...sql.matchAll(/1, (0\.\d+), true,/g)].map((m) => Number(m[1]));
    for (const h of [...heures, ...insertions]) {
      expect(h * 60).toBeGreaterThanOrEqual(9);
      expect(h * 60).toBeLessThanOrEqual(30.5);
    }
    expect(heures.length + insertions.length).toBeGreaterThanOrEqual(6);
  });

  it("le producteur livre la matière comprise et ne touche à aucune fonction", () => {
    expect(sql).toContain("fournit_matiere = true");
    expect(sql).not.toContain("create or replace function");
    expect(sql).not.toMatch(/delete from public\.faconniers/);
  });
});

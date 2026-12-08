import { describe, expect, it } from "vitest";
import { GROUPES_MENU, lienActif } from "./menu";

const gestion = GROUPES_MENU.find((g) => g.titre === "Gestion")!;

describe("menu latéral", () => {
  it("la gestion reprend les sept fonctionnalités de la carte vierge, dans son ordre", () => {
    expect(gestion.liens.map((l) => l.libelle)).toEqual([
      "Salariés", "Banque", "Marketing", "Production", "Locaux", "Stock et ventes", "Société",
    ]);
  });

  it("chaque écran du jeu reste accessible depuis le menu", () => {
    const adresses = GROUPES_MENU.flatMap((g) => g.liens.flatMap((l) => [l.href, ...(l.sousPages ?? []).map((s) => s.href)]));
    for (const a of ["/salaries", "/banque", "/marketing", "/atelier", "/achats", "/locaux", "/stock", "/produits", "/magasin", "/societe", "/marche"]) {
      expect(adresses).toContain(a);
    }
  });

  it("Production regroupe la fabrication et les achats ; Stock et ventes regroupe stock, prix et magasin", () => {
    const sous = (nom: string) => gestion.liens.find((l) => l.libelle === nom)!.sousPages!.map((s) => s.href);
    expect(sous("Production")).toEqual(["/atelier", "/achats"]);
    expect(sous("Stock et ventes")).toEqual(["/stock", "/produits", "/magasin"]);
  });

  it("une entrée regroupée est active sur chacune de ses pages", () => {
    const stock = gestion.liens.find((l) => l.libelle === "Stock et ventes")!;
    expect(lienActif(stock, "/magasin")).toBe(true);
    expect(lienActif(stock, "/banque")).toBe(false);
  });

  it("les missions restent actives sur le classement et la fiche d'une société", () => {
    const missions = GROUPES_MENU.flatMap((g) => g.liens).find((l) => l.href === "/missions")!;
    expect(lienActif(missions, "/classement")).toBe(true);
    expect(lienActif(missions, "/societes/abc")).toBe(true);
  });
});

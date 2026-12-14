import { describe, expect, it } from "vitest";
import { evaluerGrille, type Critere, type Indicateurs } from "./grille";

const criteres: Critere[] = [
  { id: "c1", indicateur: "margeOperationnelle", sens: "min", seuil: 0.1 },
  { id: "c2", indicateur: "detteNetteSurEbitda", sens: "max", seuil: 3 },
  { id: "c3", indicateur: "roce", sens: "min", seuil: 0.12 },
];
const ind: Indicateurs = {
  margeOperationnelle: { valeur: 0.15, source: "ESEF 2024" },
  detteNetteSurEbitda: { valeur: 4.2, source: "ESEF 2024" },
  roce: { valeur: null, source: "donnée absente" },
};

describe("grille d'investissement", () => {
  const r = evaluerGrille(criteres, ind);
  it("passe, coince ou inconnu, avec la source", () => {
    expect(r.lignes.map((l) => l.statut)).toEqual(["passe", "coince", "inconnu"]);
    expect(r.lignes[0]!.source).toBe("ESEF 2024");
  });
  it("sépare arguments pour et contre, sans verdict d'achat ou de vente", () => {
    expect(r.pour).toHaveLength(1);
    expect(r.contre).toHaveLength(1);
    expect(r.inconnus).toHaveLength(1);
    expect(JSON.stringify(r)).not.toMatch(/acheter|vendre/i);
  });
  it("le seuil est inclusif", () => {
    const x = evaluerGrille([{ id: "a", indicateur: "roce", sens: "min", seuil: 0.12 }], { roce: { valeur: 0.12, source: "s" } });
    expect(x.lignes[0]!.statut).toBe("passe");
  });
});

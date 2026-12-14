import { describe, expect, it } from "vitest";
import { analyseTexteSchema, garderPagesValides } from "./schema";

const a = {
  modeleEconomique: [{ texte: "Vente de sacs", page: 2 }, { texte: "Inventé", page: 99 }],
  strategie: [{ texte: "Croissance", page: 2 }],
  risques: [{ texte: "Change", page: 4 }],
  concurrents: [{ nom: "X", page: 5 }, { nom: "Y", page: 77 }],
};

describe("schéma de l'analyse du texte", () => {
  it("accepte une sortie conforme et refuse une page manquante", () => {
    expect(analyseTexteSchema.safeParse(a).success).toBe(true);
    expect(analyseTexteSchema.safeParse({ ...a, strategie: [{ texte: "sans page" }] }).success).toBe(false);
  });
  it("retire toute affirmation citant une page non envoyée", () => {
    const r = garderPagesValides(a, [2, 4, 5]);
    expect(r.retirees).toBe(2);
    expect(r.analyse.modeleEconomique).toHaveLength(1);
    expect(r.analyse.concurrents.map((c) => c.nom)).toEqual(["X"]);
  });
});

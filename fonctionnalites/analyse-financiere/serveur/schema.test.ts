import { describe, expect, it } from "vitest";
import { analyseACompleter, analyseTexteSchema, garderPagesValides } from "./schema";

const a = {
  modeleEconomique: [{ texte: "Vente de sacs", page: 2 }, { texte: "Inventé", page: 99 }],
  strategie: [{ texte: "Croissance", page: 2 }],
  risques: [{ texte: "Change", page: 4 }],
  concurrents: [{ nom: "X", page: 5 }, { nom: "Y", page: 77 }],
  concentration: [{ texte: "Premier client : 12 % du CA", page: 4 }, { texte: "Inventé", page: 88 }],
  prix: [],
  gouvernance: [{ texte: "Famille actionnaire de contrôle", page: 5 }],
  horsBilanLitiges: [],
  objectifsDirection: [{ texte: "Marge opérationnelle visée à 40 %", page: 2 }],
  repartition: [],
  detteEcheances: [],
};

describe("schéma de l'analyse du texte", () => {
  it("accepte une sortie conforme et refuse une page manquante", () => {
    expect(analyseTexteSchema.safeParse(a).success).toBe(true);
    expect(analyseTexteSchema.safeParse({ ...a, strategie: [{ texte: "sans page" }] }).success).toBe(false);
  });
  it("retire toute affirmation citant une page non envoyée", () => {
    const r = garderPagesValides(a, [2, 4, 5]);
    expect(r.retirees).toBe(3);
    expect(r.analyse.modeleEconomique).toHaveLength(1);
    expect(r.analyse.concurrents.map((c) => c.nom)).toEqual(["X"]);
  });
  it("retire aussi les pages inventées des nouvelles rubriques", () => {
    const r = garderPagesValides(a, [2, 4, 5]);
    expect(r.analyse.concentration.map((x) => x.page)).toEqual([4]);
    expect(r.analyse.gouvernance).toHaveLength(1);
  });
  it("repère une ancienne analyse sans les nouvelles rubriques", () => {
    const ancienne = { modeleEconomique: [], strategie: [], risques: [], concurrents: [] };
    expect(analyseACompleter(ancienne)).toBe(true);
    expect(analyseACompleter(a)).toBe(false);
    expect(analyseTexteSchema.safeParse(ancienne).success).toBe(false);
  });
});

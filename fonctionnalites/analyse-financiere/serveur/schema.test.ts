import { describe, expect, it } from "vitest";
import { analyseACompleter, analyseTexteSchema, corpsNotes, garderPagesValides } from "./schema";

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

describe("notes saisies à la main", () => {
  const base = { societeId: "6f1c2b0e-1b7a-4c1e-9d3a-2f0e5a1b7c11", concurrents: [], dirigeants: [], chiffresTexte: {} };
  it("accepte des notes complètes", () => {
    const r = corpsNotes.safeParse({
      ...base,
      concurrents: [{ nom: "X", per: 22.5, date: "2026-12-01" }],
      dirigeants: [{ date: "2026-11-02", nom: "Y", sens: "achat", montantCentimes: 50_000_00 }],
      chiffresTexte: { partPremierClient: { valeur: 0.12, page: 14, exercice: 2025 } },
    });
    expect(r.success).toBe(true);
  });
  it("exige la page d'un chiffre lu dans le texte et refuse une part hors de 0 à 100 %", () => {
    expect(corpsNotes.safeParse({ ...base, chiffresTexte: { partPremierClient: { valeur: 0.12, exercice: 2025 } } }).success).toBe(false);
    expect(corpsNotes.safeParse({ ...base, chiffresTexte: { partPremierClient: { valeur: 12, page: 3, exercice: 2025 } } }).success).toBe(false);
  });
  it("refuse un multiple négatif et un sens inconnu", () => {
    expect(corpsNotes.safeParse({ ...base, concurrents: [{ nom: "X", per: -3, date: "2026-12-01" }] }).success).toBe(false);
    expect(corpsNotes.safeParse({ ...base, dirigeants: [{ date: "2026-11-02", nom: "Y", sens: "prêt" }] }).success).toBe(false);
  });
});


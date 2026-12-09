import { describe, expect, it } from "vitest";
import { chargerPreteursV1, validerPreteurs } from "./preteurs.js";
import { ValidationError } from "./validate.js";

describe("catalogue des prêteurs (banque, chantier C)", () => {
  const catalogue = chargerPreteursV1();

  it("contient trois banques et deux fonds, aux identifiants uniques", () => {
    expect(catalogue.filter((p) => p.profil === "banque")).toHaveLength(3);
    expect(catalogue.filter((p) => p.profil === "fonds")).toHaveLength(2);
    expect(new Set(catalogue.map((p) => p.id)).size).toBe(catalogue.length);
  });

  it("chaque prêteur cite sa source et a des montants en centimes entiers", () => {
    for (const p of catalogue) {
      expect(p.source.length).toBeGreaterThan(20);
      expect(Number.isInteger(p.montant_max_centimes)).toBe(true);
      expect(Number.isInteger(p.frais_dossier_min_centimes)).toBe(true);
    }
  });

  it("les fonds répondent tout de suite et tolèrent plus d'endettement que les banques", () => {
    for (const p of catalogue) {
      if (p.profil === "fonds") {
        expect(p.delai_reponse_heures).toBe(0);
        expect(p.tolerance_endettement).toBeGreaterThan(1);
      } else {
        expect(p.delai_reponse_heures).toBeGreaterThan(0);
      }
    }
  });

  it("au moins un prêteur accepte chaque note, jusqu'à E", () => {
    expect(catalogue.some((p) => p.note_max === "E")).toBe(true);
  });

  it("refuse un profil inconnu, une note hors A–E, un objet préféré non financé, un doublon", () => {
    const base = { ...catalogue[0]! };
    expect(() => validerPreteurs([{ ...base, profil: "assureur" }])).toThrow(ValidationError);
    expect(() => validerPreteurs([{ ...base, note_max: "F" }])).toThrow(/note de A à E/);
    expect(() =>
      validerPreteurs([{ ...base, objets_finances: ["tresorerie"], objet_prefere: "immobilier" }]),
    ).toThrow(/objet préféré/);
    expect(() => validerPreteurs([base, base])).toThrow(/double/);
    expect(() => validerPreteurs([{ ...base, montant_max_centimes: 10.5 }])).toThrow(/entier/);
    expect(() => validerPreteurs([])).toThrow(ValidationError);
  });
});

import { describe, expect, it } from "vitest";
import { chargerPreteursV1, validerPreteurs } from "./preteurs.js";
import { ValidationError } from "./validate.js";

describe("catalogue des prêteurs (banque, chantier C)", () => {
  const catalogue = chargerPreteursV1();

  it("contient trois banques et deux prêteurs non bancaires actifs, aux identifiants uniques", () => {
    const actifs = catalogue.filter((p) => p.actif !== false);
    expect(actifs.filter((p) => p.profil === "banque")).toHaveLength(3);
    expect(actifs.filter((p) => p.profil === "fonds")).toHaveLength(2);
    expect(new Set(catalogue.map((p) => p.id)).size).toBe(catalogue.length);
  });

  it("chaque prêteur cite sa source et a des montants en centimes entiers", () => {
    for (const p of catalogue) {
      expect(p.source.length).toBeGreaterThan(20);
      expect(Number.isInteger(p.montant_max_centimes)).toBe(true);
      expect(Number.isInteger(p.frais_dossier_min_centimes)).toBe(true);
    }
  });

  it("les banques exigent plus de couverture et d'apport que les prêteurs non bancaires", () => {
    const actifs = catalogue.filter((p) => p.actif !== false);
    const minBanque = Math.min(...actifs.filter((p) => p.profil === "banque").map((p) => p.couverture_min));
    const maxAutres = Math.max(...actifs.filter((p) => p.profil === "fonds").map((p) => p.couverture_min));
    expect(minBanque).toBeGreaterThan(maxAutres);
    for (const p of actifs.filter((x) => x.profil === "banque")) {
      expect(p.delai_reponse_heures).toBeGreaterThan(0);
      expect(p.apport_min).toBeGreaterThanOrEqual(0.2);
    }
  });

  it("seul le dernier recours prête adossé au stock, en crédit de stock seulement", () => {
    const adosses = catalogue.filter((p) => p.adosse_stocks);
    expect(adosses.map((p) => p.id)).toEqual(["fonds_audace"]);
    expect(adosses[0]!.objets_finances).toEqual(["tresorerie"]);
    expect(adosses[0]!.couverture_min).toBe(0);
  });

  it("le fonds de dette privée est gardé au catalogue mais ne fait plus d'offres", () => {
    expect(catalogue.find((p) => p.id === "fonds_meridien")?.actif).toBe(false);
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

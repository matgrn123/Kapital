import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { ErreurVille, parametresVilleDepuis, passantsSelonVille, prixSelonVille, VILLES } from "./ville.js";

const PARAMS = chargerParametresV1();
const ATELIER = chargerBatimentsV1().find((b) => b.id === "petit_atelier")!;
const BOUTIQUE = chargerBatimentsV1().find((b) => b.categorie === "boutique")!;

describe("villes", () => {
  it("deux villes : la petite (prix du catalogue) et la grande", () => {
    expect(VILLES).toEqual(["petite", "grande"]);
  });

  it("lit les trois coefficients de la grande ville dans les paramètres sourcés", () => {
    expect(parametresVilleDepuis(PARAMS)).toEqual({ coefLoyer: 1.6, coefPrix: 1.6, coefPassants: 2 });
  });

  it("refuse un coefficient manquant ou inférieur ou égal à 0", () => {
    const sans = { ...PARAMS };
    delete sans["ville_grande_coef_loyer"];
    expect(() => parametresVilleDepuis(sans)).toThrow(ErreurVille);
    const nul = { ...PARAMS, ville_grande_coef_prix: { ...PARAMS["ville_grande_coef_prix"]!, valeur: 0 } };
    expect(() => parametresVilleDepuis(nul)).toThrow(/ville_grande_coef_prix/);
  });
});

describe("prixSelonVille", () => {
  it("petite ville : les prix du catalogue, sans changement", () => {
    expect(prixSelonVille(ATELIER, "petite", PARAMS)).toEqual({
      loyerMensuel: 90_000,
      chargesMensuelles: 15_000,
      prixAchat: 11_000_000,
      amenagement: 400_000,
    });
  });

  it("grande ville : loyer et charges × 1,6, prix d'achat × 1,6, aménagement inchangé", () => {
    expect(prixSelonVille(ATELIER, "grande", PARAMS)).toEqual({
      loyerMensuel: 144_000,
      chargesMensuelles: 24_000,
      prixAchat: 17_600_000,
      amenagement: 400_000,
    });
  });

  it("arrondit au centime et renvoie des entiers", () => {
    const b = { ...ATELIER, loyer_mensuel_centimes: 12_345, charges_mensuelles_centimes: 101, prix_achat_centimes: 999_999 };
    const r = prixSelonVille(b, "grande", PARAMS);
    expect(r.loyerMensuel).toBe(19_752);
    expect(r.chargesMensuelles).toBe(162);
    expect(r.prixAchat).toBe(1_599_998);
    for (const v of Object.values(r)) expect(Number.isInteger(v)).toBe(true);
  });
});

describe("passantsSelonVille", () => {
  it("la grande ville double les passants d'une boutique", () => {
    const passants = BOUTIQUE.effet.type === "point_de_vente" ? BOUTIQUE.effet.passants_par_jour : 0;
    expect(passantsSelonVille(passants, "petite", PARAMS)).toBe(passants);
    expect(passantsSelonVille(passants, "grande", PARAMS)).toBe(passants * 2);
  });
});

import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import { centimes } from "../../../../noyau/regles/types/index.js";
import { fraisApproche } from "./transport.js";

const params = chargerParametresV1();

describe("fraisApproche : transport, droits de douane, TVA à l'import", () => {
  it("camion depuis l'UE : 0,15 € la pièce, ni droits ni TVA d'import", () => {
    const r = fraisApproche({ quantite: 100, prixParPiece: centimes(700), modeTransport: "camion", regimeDouane: "ue", params });
    expect(r).toEqual({ transport: 1500, droits: 0, tvaImport: 0, total: 1500 });
  });
  it("producteur en France (grossiste) : aucun frais", () => {
    const r = fraisApproche({ quantite: 50, prixParPiece: centimes(900), modeTransport: "aucun", regimeDouane: "ue", params });
    expect(r.total).toBe(0);
  });
  it("bateau depuis la Chine : 0,30 € la pièce et 12 % de droits sur le prix", () => {
    const r = fraisApproche({ quantite: 300, prixParPiece: centimes(600), modeTransport: "bateau", regimeDouane: "standard", params });
    expect(r.transport).toBe(9000);
    expect(r.droits).toBe(21600); // 12 % de 300 × 6 €
    expect(r.total).toBe(30600);
    // TVA 20 % sur prix + transport + droits : déductible, donc hors du coût.
    expect(r.tvaImport).toBe(Math.round((180000 + 9000 + 21600) * 0.2));
  });
  it("accord commercial (Bangladesh, Pakistan, Turquie) : droits à 0 %", () => {
    const r = fraisApproche({ quantite: 500, prixParPiece: centimes(250), modeTransport: "bateau", regimeDouane: "accord", params });
    expect(r.droits).toBe(0);
    expect(r.tvaImport).toBeGreaterThan(0);
  });
});

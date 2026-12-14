import { describe, expect, it } from "vitest";
import { choisirPages } from "./tri-pdf";

const page = (numero: number, texte: string) => ({ numero, texte });

describe("tri des pages du DEU", () => {
  const pages = [
    page(1, "Sommaire"),
    page(2, "Présentation du Groupe et de son modèle économique. Notre stratégie de croissance."),
    page(3, "Tableau de rémunération des mandataires sociaux"),
    page(4, "Facteurs de risque : risque de change, risque client, risque de concurrence."),
    page(5, "Nos principaux concurrents sont X et Y sur le marché du luxe."),
    page(6, "Annexe sociale : effectifs"),
  ];
  it("garde les pages utiles, dans l'ordre, avec leur vrai numéro", () => {
    const r = choisirPages(pages, 10);
    expect(r.map((p) => p.numero)).toEqual([2, 4, 5]);
  });
  it("respecte le maximum de pages en gardant les mieux notées", () => {
    const r = choisirPages(pages, 2);
    expect(r).toHaveLength(2);
    expect(r.map((p) => p.numero)).toEqual([...r.map((p) => p.numero)].sort((a, b) => a - b));
  });
  it("renvoie une liste vide si rien ne correspond", () => {
    expect(choisirPages([page(1, "abc")], 5)).toEqual([]);
  });
  it("retient aussi les pages sur la gouvernance, les litiges et les objectifs", () => {
    const r = choisirPages([
      page(1, "Sommaire"),
      page(2, "Gouvernance : actionnaire de contrôle et droits de vote double."),
      page(3, "Litiges et contentieux en cours, engagements hors bilan."),
      page(4, "Objectifs financiers 2030 et perspectives."),
      page(5, "Répartition géographique du chiffre d'affaires. Principaux clients."),
    ], 10);
    expect(r.map((p) => p.numero)).toEqual([2, 3, 4, 5]);
  });
});

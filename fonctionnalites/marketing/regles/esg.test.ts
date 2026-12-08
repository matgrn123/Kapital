import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { centimes } from "../../../noyau/regles/types/primitifs.js";
import { achatsEsgDepuisLignes, clePays, notePays, reglesEsgDepuisParametres, scoreEsg, type AchatEsg } from "./esg.js";
import { fluxImage, reglesImageDepuisParametres } from "./image.js";
import { coefficientsMarketingDepuisParametres } from "./jauges.js";

const params = chargerParametresV1();
const r = reglesEsgDepuisParametres(params);

const matiere = (pays: string, euros: number): AchatEsg => ({ nature: "matiere", pays, montant: centimes(euros * 100), pieces: 0 });
const facon = (pays: string, pieces: number, euros: number): AchatEsg => ({ nature: "facon", pays, montant: centimes(euros * 100), pieces });
const atelier = (pieces: number): AchatEsg => ({ nature: "atelier", pays: "France", montant: centimes(0), pieces });

describe("score ESG", () => {
  it("lit une note par pays, avec une note par défaut pour un pays inconnu", () => {
    expect(clePays("Turquie")).toBe("turquie");
    expect(clePays("Côte d'Ivoire")).toBe("cote_d_ivoire");
    expect(notePays("France", r).s).toBeGreaterThan(notePays("Turquie", r).s);
    expect(notePays("Atlantide", r)).toEqual(r.defaut);
  });

  it("pas de score tant que la marque n'a rien acheté ni fabriqué", () => {
    expect(scoreEsg([], 0, r)).toBeNull();
  });

  it("acheter en France donne une meilleure note qu'acheter en Turquie", () => {
    const france = scoreEsg([matiere("France", 1000), atelier(100)], 0, r)!;
    const turquie = scoreEsg([matiere("Turquie", 1000), facon("Turquie", 100, 300)], 0, r)!;
    expect(france.total).toBeGreaterThan(turquie.total);
    expect(france.s).toBe(notePays("France", r).s);
    expect(turquie.causes[0]).toContain("Turquie");
  });

  it("E pèse les montants, S pèse les pièces cousues", () => {
    // Beaucoup d'argent en France (matière), mais toutes les pièces cousues en Turquie.
    const sc = scoreEsg([matiere("France", 9000), facon("Turquie", 100, 1000)], 0, r)!;
    expect(sc.s).toBe(notePays("Turquie", r).s);
    expect(sc.e).toBeCloseTo((notePays("France", r).e * 9000 + notePays("Turquie", r).e * 1000) / 10000, 1);
  });

  it("un scandale fait perdre des points de gouvernance, jamais sous 0", () => {
    const sans = scoreEsg([matiere("France", 100)], 0, r)!;
    const avec = scoreEsg([matiere("France", 100)], 1, r)!;
    expect(sans.g).toBe(100);
    expect(avec.g).toBe(100 - r.malusScandale);
    expect(avec.total).toBeLessThan(sans.total);
    expect(scoreEsg([matiere("France", 100)], 99, r)!.g).toBe(0);
    expect(avec.causes.at(-1)).toContain("scandale");
  });

  it("convertit les commandes lues en base", () => {
    const achats = achatsEsgDepuisLignes(
      [{ quantite: "10", prix_unitaire_centimes: 500, pays: "Portugal" }],
      [
        { quantite: 50, lieu_type: "atelier", prix_facon_par_piece_centimes: null, pays: null },
        { quantite: 20, lieu_type: "faconnier", prix_facon_par_piece_centimes: 300, pays: "Turquie" },
      ],
    );
    expect(achats).toEqual([
      { nature: "matiere", pays: "Portugal", montant: 5000, pieces: 0 },
      { nature: "atelier", pays: "France", montant: 0, pieces: 50 },
      { nature: "facon", pays: "Turquie", montant: 6000, pieces: 20 },
    ]);
  });
});

describe("l'axe « engagée » de l'image suit le vrai score ESG", () => {
  const ri = reglesImageDepuisParametres(params);
  const c = coefficientsMarketingDepuisParametres(params);
  const image = { luxe: 0, tendance: 0, ethique: 80, prixBas: 0 };

  it("une marque qui se dit engagée mais achète mal perd cette image", () => {
    const apres = fluxImage(image, 6, [], null, ri, c, 30);
    expect(apres.ethique).toBeLessThan(60);
    expect(apres.ethique).toBeGreaterThan(0);
  });

  it("sans score ESG, l'axe s'efface seulement", () => {
    const sans = fluxImage(image, 6, [], null, ri, c);
    expect(sans.ethique).toBeCloseTo(80 * Math.exp(-ri.decroissanceMois * 6), 9);
  });

  it("un mois d'un bloc = le même mois en deux moitiés", () => {
    const bloc = fluxImage(image, 1, [], 60, ri, c, 30);
    const deux = fluxImage(fluxImage(image, 0.5, [], 60, ri, c, 30), 0.5, [], 60, ri, c, 30);
    expect(deux.ethique).toBeCloseTo(bloc.ethique, 9);
  });
});

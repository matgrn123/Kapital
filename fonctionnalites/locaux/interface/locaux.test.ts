import { describe, expect, it } from "vitest";
import { chargerBatimentsV1 } from "@kapital/content";
import {
  capacitesAffichees,
  libelleType,
  libelleVille,
  lienLocaux,
  localAffiche,
  localVise,
  messageSignature,
  salariesDuLocal,
  TYPES_LOCAUX,
  typeAffiche,
  typeDeCategorie,
  villeAffichee,
} from "./locaux";

const CATALOGUE = chargerBatimentsV1();
const batiment = (id: string) => CATALOGUE.find((b) => b.id === id)!;

describe("types de locaux et villes (onglets de l'écran)", () => {
  it("quatre types, dans l'ordre des onglets : bureau, atelier, usine, magasin", () => {
    expect(TYPES_LOCAUX).toEqual(["bureau", "atelier", "usine", "magasin"]);
    expect(TYPES_LOCAUX.map(libelleType)).toEqual(["Bureau", "Atelier", "Usine", "Magasin"]);
  });

  it("le type affiché : celui de l'adresse, sinon l'atelier ; la valeur répétée compte une fois", () => {
    expect(typeAffiche("usine")).toBe("usine");
    expect(typeAffiche(["bureau", "usine"])).toBe("bureau");
    expect(typeAffiche("chateau")).toBe("atelier");
    expect(typeAffiche(undefined)).toBe("atelier");
  });

  it("la ville affichée : celle de l'adresse, sinon la petite", () => {
    expect(villeAffichee("grande")).toBe("grande");
    expect(villeAffichee("lyon")).toBe("petite");
    expect(villeAffichee(undefined)).toBe("petite");
    expect([libelleVille("petite"), libelleVille("grande")]).toEqual(["Petite ville", "Grande ville"]);
  });

  it("une catégorie du catalogue donne son type d'onglet : la boutique est le magasin", () => {
    expect(typeDeCategorie("boutique")).toBe("magasin");
    expect(typeDeCategorie("usine")).toBe("usine");
    expect(typeDeCategorie("bureau")).toBe("bureau");
    expect(typeDeCategorie("atelier")).toBe("atelier");
    expect(typeDeCategorie("prestige")).toBeNull();
  });

  it("le lien d'un onglet garde la ville ; le magasin n'a pas de ville", () => {
    expect(lienLocaux("usine", "grande")).toBe("/locaux?type=usine&ville=grande");
    expect(lienLocaux("atelier", "petite")).toBe("/locaux?type=atelier&ville=petite");
    expect(lienLocaux("magasin", "grande")).toBe("/locaux?type=magasin");
  });
});

describe("capacitesAffichees : ce que permet un local", () => {
  it("l'atelier : 4 postes, 2 000 pièces, 1 place de bureau, pas de bonus", () => {
    expect(capacitesAffichees(batiment("petit_atelier"))).toEqual([
      ["Postes de production (au plus)", "4"],
      ["Stock de pièces finies", "2 000 pièces"],
      ["Places de bureau", "1"],
    ]);
  });

  it("la grande usine : 25 postes, 20 000 pièces, 3 places de bureau et la cadence en plus", () => {
    expect(capacitesAffichees(batiment("grande_usine"))).toEqual([
      ["Postes de production (au plus)", "25"],
      ["Stock de pièces finies", "20 000 pièces"],
      ["Places de bureau", "3"],
      ["Cadence de production", "+20 %"],
    ]);
  });

  it("le bureau : seulement des places de bureau", () => {
    expect(capacitesAffichees(batiment("petit_bureau"))).toEqual([["Places de bureau", "4"]]);
  });

  it("le magasin : du stock de vente et des passants", () => {
    const l = capacitesAffichees(batiment("boutique_quartier_createurs"));
    expect(l.map((x) => x[0])).toEqual(["Stock de pièces finies", "Passants par jour"]);
    expect(l[1]![1]).toBe("2 500");
  });
});

describe("messageSignature selon le type de local", () => {
  it("le bureau loué ou acheté parle d'encadrement, l'usine de ses postes", () => {
    expect(messageSignature("bail", "bureau")).toMatch(/bureau/i);
    expect(messageSignature("bail", "bureau")).toMatch(/encadrement|cadre/i);
    expect(messageSignature("achat", "usine")).toMatch(/usine/i);
    expect(messageSignature("bail", "usine")).toMatch(/^Bail signé/);
  });
  it("sans type ou avec un type inconnu : le message de l'atelier, comme avant", () => {
    expect(messageSignature("bail", undefined)).toBe(messageSignature("bail"));
    expect(messageSignature("bail", "chateau")).toBe(messageSignature("bail"));
  });
});

describe("messageSignature", () => {
  it("annonce le bail signé ou le local acheté, en haut de la page Locaux", () => {
    expect(messageSignature("bail")).toMatch(/^Bail signé/);
    expect(messageSignature("achat")).toMatch(/^Local acheté/);
  });
  it("ne dit rien sans signature, ou avec une valeur inconnue", () => {
    expect(messageSignature(undefined)).toBeNull();
    expect(messageSignature("autre")).toBeNull();
  });
  it("lit la première valeur si le paramètre est répété", () => {
    expect(messageSignature(["bail", "achat"])).toMatch(/^Bail signé/);
  });
});

const A = { id: "wA", mode_detention: "bail" };
const B = { id: "wB", mode_detention: "credit" };
const C = { id: "wC", mode_detention: "bail" };

describe("3D-7 : local visé par un congé", () => {
  it("le local demandé, s'il est à la société", () => {
    expect(localVise([A, C], "wC")).toEqual({ ok: true, id: "wC" });
    expect(localVise([A], "wZ")).toMatchObject({ ok: false, code: "aucun_local" });
  });

  it("sans précision : le seul local loué, refus s'il y en a plusieurs ou aucun", () => {
    expect(localVise([A, B])).toEqual({ ok: true, id: "wA" });
    expect(localVise([A, C])).toMatchObject({ ok: false, code: "local_a_preciser" });
    expect(localVise([B])).toMatchObject({ ok: false, code: "aucun_local" });
    expect(localVise([])).toMatchObject({ ok: false, code: "aucun_local" });
  });
});

describe("3D-7 : local affiché (?local=<id>)", () => {
  it("celui demandé, sinon le plus ancien, sinon aucun", () => {
    expect(localAffiche([A, B], "wB")).toBe(B);
    expect(localAffiche([A, B], "inconnu")).toBe(A);
    expect(localAffiche([A, B], null)).toBe(A);
    expect(localAffiche([], "wA")).toBeNull();
  });
});

describe("3D-7 : salariés dessinés dans chaque local", () => {
  const s = (id: string, poste = "artisan") => ({ id, poste });
  const equipe = [s("a"), s("b"), s("chef", "encadrement"), s("c"), s("d")];

  it("les artisans remplissent les postes local par local ; le surplus et l'encadrement restent au premier", () => {
    expect(salariesDuLocal(equipe, [2, 1], 0).map((x) => x.id)).toEqual(["a", "b", "d", "chef"]);
    expect(salariesDuLocal(equipe, [2, 1], 1).map((x) => x.id)).toEqual(["c"]);
  });

  it("un seul local : tout le monde, comme avant", () => {
    expect(salariesDuLocal(equipe, [2], 0)).toHaveLength(equipe.length);
  });
});

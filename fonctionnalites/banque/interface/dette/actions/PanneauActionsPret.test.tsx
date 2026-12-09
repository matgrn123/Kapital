import { chargerParametresV1 } from "@kapital/content";
import { centimes, idPret, moisJeu, reglesRemboursementDepuis, type Pret } from "@kapital/engine";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));
// Le banc de test transforme le JSX en appels React.createElement (pas de runtime automatique).
(globalThis as { React?: typeof React }).React = React;

const { PanneauActionsPret, VoletAnticipe, VoletReport } = await import("./PanneauActionsPret");

const regles = reglesRemboursementDepuis(chargerParametresV1());
const NOV = 2026 * 12 + 10;
const pret: Pret = {
  id: idPret("p"),
  objet: "equipement",
  capitalInitial: centimes(1_200_000),
  capitalRestant: centimes(1_200_000),
  tauxAnnuel: 0.06,
  dureeTotaleMois: 24,
  moisDebut: moisJeu(NOV - 4),
};
// Prêt signé en juillet : l'échéance n°4 tombe fin novembre (report possible après 3 échéances).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const html = (el: (props: any) => React.ReactElement, props: Record<string, unknown>) =>
  renderToStaticMarkup(createElement(el as never, props as never));
const texte = (h: string) => h.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("panneau des actions d'un prêt (rendu)", () => {
  it("deux boutons, aucun volet ouvert", () => {
    const h = texte(html(PanneauActionsPret, { pret, tresorerie: 5_000_000, statutEntreprise: "active", mois: NOV, regles }));
    expect(h).toContain("Rembourser par anticipation");
    expect(h).toContain("Demander un report");
  });

  it("remboursement anticipé total : économie, indemnité, gain net en mots, écriture", () => {
    const h = texte(html(VoletAnticipe, { pret, tresorerie: 5_000_000, mois: NOV, regles, onFermer: () => undefined }));
    expect(h).toContain("Économie d'intérêts");
    expect(h).toContain("Indemnité");
    expect(h).toContain("Gain net");
    expect(h).toMatch(/Rentable|Neutre|Tu perds/);
    expect(h).toContain("164");
    expect(h).toContain("668");
    expect(h).toContain("Confirmer : solder le prêt");
  });

  it("trésorerie trop faible : refus lisible avec un conseil", () => {
    const h = texte(html(VoletAnticipe, { pret, tresorerie: 100_000, mois: NOV, regles, onFermer: () => undefined }));
    expect(h).toContain("on ne rembourse pas un prêt avec un découvert");
    expect(h).toContain("Rembourse au plus");
  });

  it("report : accord chiffré, ou refus motivé", () => {
    const accord = texte(html(VoletReport, { pret, statutEntreprise: "active", mois: NOV, regles, onFermer: () => undefined }));
    expect(accord).toContain("Accordé");
    expect(accord).toContain("Coût du report");
    expect(accord).toContain("Intérêts intercalaires");
    const refus = texte(html(VoletReport, { pret, statutEntreprise: "en_difficulte", mois: NOV, regles, onFermer: () => undefined }));
    expect(refus).toContain("Refusé");
    expect(refus).toContain("Ce qu'il faudrait changer");
  });
});

import { chargerParametresV1 } from "@kapital/content";
import { centimes, idPret, lignesEcheancier, moisJeu, reglesRemboursementDepuis, type Pret } from "@kapital/engine";
import { describe, expect, it } from "vitest";
import { etatBandeau } from "./bandeau";

const regles = reglesRemboursementDepuis(chargerParametresV1());
const NOV = 2026 * 12 + 10;
const pret: Pret = {
  id: idPret("p"),
  objet: "equipement",
  capitalInitial: centimes(1_200_000),
  capitalRestant: centimes(1_200_000),
  tauxAnnuel: 0.06,
  dureeTotaleMois: 24,
  moisDebut: moisJeu(NOV - 1),
};
const affiche = (p: Pret, statut = "actif") => ({ pret: p, libelle: "prêt d'équipement", statut });
const mensualite = lignesEcheancier(pret)[0]!.montant;

describe("bandeau d'incidents", () => {
  it("rien quand tout va bien", () => {
    expect(etatBandeau({ prets: [affiche(pret)], impayes: [], tresorerie: 1_000_000, mois: NOV, regles })).toBeNull();
    expect(etatBandeau({ prets: [], impayes: [], tresorerie: -9_000_000, mois: NOV, regles })).toBeNull();
  });

  it("à surveiller avant l'incident : l'échéance de fin de mois ne passerait pas", () => {
    const e = etatBandeau({ prets: [affiche(pret)], impayes: [], tresorerie: -500_000 + mensualite - 1, mois: NOV, regles });
    expect(e?.niveau).toBe("a_surveiller");
    expect(e?.alertes[0]?.titre).toBe("Échéance menacée");
  });

  it("un impayé : à surveiller, avec la pénalité et le nombre d'impayés avant la déchéance", () => {
    const e = etatBandeau({
      prets: [affiche({ ...pret, incidents: 1 })],
      impayes: [{ pretId: "p", mois: NOV - 1, montantEcheance: 53_000, penalite: 3_710 }],
      tresorerie: 0,
      mois: NOV,
      regles,
    });
    expect(e?.niveau).toBe("a_surveiller");
    expect(e?.alertes[0]?.constat).toContain("octobre 2026");
    expect(e?.alertes[0]?.constat).toContain("37,10");
    expect(e?.alertes[0]?.consequence).toContain("Encore 2 impayés");
  });

  it("deux impayés : dangereux, mise en demeure", () => {
    const e = etatBandeau({ prets: [affiche({ ...pret, incidents: 2 })], impayes: [], tresorerie: 0, mois: NOV, regles });
    expect(e?.niveau).toBe("dangereux");
    expect(e?.alertes[0]?.titre).toBe("Mise en demeure");
    expect(e?.alertes[0]?.consequence).toContain("Encore 1 impayé");
  });

  it("déchéance : dangereux, avec la somme exigée, ce qui a été prélevé et ce qui reste dû", () => {
    const e = etatBandeau({
      prets: [
        affiche(
          { ...pret, capitalRestant: centimes(800_000), dechuAuMois: moisJeu(NOV - 1), montantExige: centimes(1_290_000) },
          "defaut",
        ),
      ],
      impayes: [],
      decheances: [{ pretId: "p", motif: "impayes", preleve: 90_000, resteDu: 1_200_000 }],
      appels: [{ pretId: "p", impute: 400_000, garantPublic: 0 }],
      tresorerie: 0,
      mois: NOV,
      regles,
    });
    expect(e?.niveau).toBe("dangereux");
    expect(e?.alertes[0]?.titre).toBe("Déchéance du terme");
    expect(e?.alertes[0]?.constat).toMatch(/12.900,00/);
    expect(e?.alertes[0]?.consequence).toMatch(/900,00/);
    expect(e?.alertes[0]?.consequence).toMatch(/4.000,00/);
    expect(e?.alertes[0]?.consequence).toMatch(/8.000,00/);
  });

  it("déchéance pour covenant : la cause est dite", () => {
    const e = etatBandeau({
      prets: [affiche({ ...pret, capitalRestant: centimes(500_000), dechuAuMois: moisJeu(NOV - 1), montantExige: centimes(1_290_000) }, "defaut")],
      impayes: [],
      decheances: [{ pretId: "p", motif: "covenants", preleve: 0, resteDu: 1_290_000 }],
      tresorerie: 0,
      mois: NOV,
      regles,
    });
    expect(e?.alertes[0]?.constat).toMatch(/engagement/);
  });

  it("prêt soldé par ses garanties le mois dernier : à surveiller, pour que le joueur le sache", () => {
    const e = etatBandeau({
      prets: [affiche({ ...pret, capitalRestant: centimes(0), dechuAuMois: moisJeu(NOV - 1), montantExige: centimes(1_290_000) }, "solde")],
      impayes: [],
      appels: [{ pretId: "p", impute: 1_200_000, garantPublic: 0 }],
      tresorerie: 0,
      mois: NOV,
      regles,
    });
    expect(e?.niveau).toBe("a_surveiller");
    expect(e?.alertes[0]?.titre).toBe("Prêt soldé par tes garanties");
  });

  it("covenant non respecté : avertissement à surveiller", () => {
    const e = etatBandeau({
      prets: [affiche({ ...pret, covenants: [{ type: "tresorerie_min", seuil: 500_000 }], manquementsCovenants: 1 })],
      impayes: [],
      tresorerie: 1_000_000,
      mois: NOV,
      regles,
    });
    expect(e?.niveau).toBe("a_surveiller");
    expect(e?.alertes[0]?.titre).toBe("Engagement du contrat non respecté");
    expect(e?.alertes[0]?.consequence).toMatch(/mois prochain/);
  });
});

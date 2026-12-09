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

  it("déchéance : dangereux, avec la somme prélevée", () => {
    const e = etatBandeau({
      prets: [affiche({ ...pret, capitalRestant: centimes(0), dechuAuMois: moisJeu(NOV - 1), montantExige: centimes(1_290_000) }, "defaut")],
      impayes: [],
      tresorerie: -1_000_000,
      mois: NOV,
      regles,
    });
    expect(e?.niveau).toBe("dangereux");
    expect(e?.alertes[0]?.titre).toBe("Déchéance du terme");
    expect(e?.alertes[0]?.consequence).toMatch(/12.900,00/);
  });
});

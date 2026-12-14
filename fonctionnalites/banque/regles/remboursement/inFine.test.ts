import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import type { Pret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, idPret, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import {
  echeancesRestantes,
  mensualiteEnCours,
  reglesRemboursementDepuis,
  simulerRemboursementAnticipe,
  traiterPretsFinDeMois,
} from "./index.js";

// Fusion B + C : un prêt in fine (chantier C) suit son échéancier in fine dans la fin de mois
// (chantier B) : intérêts seuls chaque mois, tout le capital à la dernière échéance.

const regles = reglesRemboursementDepuis(chargerParametresV1());
const DEBUT = 24_300;
const inFine: Pret = {
  id: idPret("pf"),
  objet: "equipement",
  capitalInitial: centimes(1_200_000),
  capitalRestant: centimes(1_200_000),
  tauxAnnuel: 0.06,
  dureeTotaleMois: 12,
  moisDebut: moisJeu(DEBUT),
  mode: "in_fine",
};

describe("prêt in fine dans la fin de mois", () => {
  it("paie les intérêts seuls chaque mois puis tout le capital au dernier", () => {
    let courant = inFine;
    const payes: number[] = [];
    for (let k = 1; k <= 12; k++) {
      const r = traiterPretsFinDeMois({ prets: [courant], tresorerie: 100_000_000, mois: moisJeu(DEBUT + k), regles });
      expect(r.echeancesPayees).toEqual([{ pretId: "pf", numero: k }]);
      payes.push(r.ecritures[0]!.lignes.find((l) => l.compte === "512")!.montant);
      courant = r.prets[0]!;
      if (k < 12) expect(courant.capitalRestant).toBe(1_200_000);
    }
    expect(payes.slice(0, 11).every((m) => m === 6_000)).toBe(true);
    expect(payes[11]).toBe(1_206_000);
    expect(courant.capitalRestant).toBe(0);
  });

  it("mensualité en cours = intérêts du mois, et 12 échéances restantes au départ", () => {
    expect(mensualiteEnCours(inFine)).toBe(6_000);
    expect(echeancesRestantes(inFine, DEBUT + 1)).toHaveLength(12);
  });

  it("remboursement anticipé partiel : la durée reste, l'intérêt baisse", () => {
    const s = simulerRemboursementAnticipe(
      inFine,
      { montant: centimes(600_000), mode: "duree" },
      { tresorerie: 10_000_000, mois: moisJeu(DEBUT + 1) },
      regles,
    );
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    expect(s.pretApres.capitalRestant).toBe(600_000);
    expect(echeancesRestantes(s.pretApres, DEBUT + 1)).toHaveLength(12);
    expect(mensualiteEnCours(s.pretApres)).toBe(3_000);
  });
});

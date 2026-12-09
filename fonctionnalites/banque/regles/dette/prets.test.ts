import { describe, expect, it } from "vitest";
import { centimes } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier } from "../calculs.js";
import {
  calendrierEcheancesDette,
  echeancesDuPretDette,
  etatPretDette,
  profilRemboursementDette,
  type EcheanceDette,
  type PretDette,
} from "./prets.js";

const NOV_2026 = 2026 * 12 + 10;

/** Un prêt et son échéancier exact, avec `payees` échéances déjà payées. */
function pret(p: {
  id?: string;
  capital?: number;
  taux?: number;
  duree?: number;
  moisDebut?: number | null;
  payees?: number;
  sansEcheancier?: boolean;
  statut?: PretDette["statut"];
}): PretDette {
  const capital = centimes(p.capital ?? 1_200_000);
  const duree = p.duree ?? 12;
  const taux = p.taux ?? 0.06;
  const moisDebut = p.moisDebut === undefined ? NOV_2026 : p.moisDebut;
  const payees = p.payees ?? 0;
  const ech = genererEcheancier(capital, taux, duree);
  const echeances: EcheanceDette[] = ech.map((e) => ({
    numero: e.numero,
    mois: moisDebut === null ? null : moisDebut + e.numero,
    mensualite: e.montant,
    interets: e.interets,
    amortissement: e.amortissement,
    capitalRestantApres: e.capitalRestantApres,
    payee: e.numero <= payees,
  }));
  const capitalRestant = payees === 0 ? capital : ech[payees - 1]!.capitalRestantApres;
  return {
    id: p.id ?? "p1",
    objet: "equipement",
    statut: p.statut ?? (capitalRestant > 0 ? "actif" : "solde"),
    capitalInitial: capital,
    capitalRestant,
    tauxAnnuel: taux,
    dureeMois: duree,
    moisDebut,
    echeances: p.sansEcheancier ? [] : echeances,
  };
}

describe("echeancesDuPretDette", () => {
  it("rend l'échéancier enregistré, trié par numéro", () => {
    const p = pret({ payees: 2 });
    const melange = { ...p, echeances: [...p.echeances].reverse() };
    const e = echeancesDuPretDette(melange);
    expect(e.map((x) => x.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("recalcule l'échéancier s'il manque, payé jusqu'au capital restant dû", () => {
    const avec = pret({ payees: 3 });
    const sans = pret({ payees: 3, sansEcheancier: true });
    const e = echeancesDuPretDette(sans);
    expect(e).toHaveLength(12);
    expect(e.filter((x) => x.payee)).toHaveLength(3);
    expect(e.map((x) => x.mensualite)).toEqual(avec.echeances.map((x) => x.mensualite));
    expect(e[0]!.mois).toBe(NOV_2026 + 1);
  });

  it("complète le mois d'une échéance à partir du début du prêt", () => {
    const p = pret({});
    const sansMois = { ...p, echeances: p.echeances.map((x) => ({ ...x, mois: null })) };
    expect(echeancesDuPretDette(sansMois)[4]!.mois).toBe(NOV_2026 + 5);
  });

  it("prêt sans durée ni capital : aucun échéancier, pas d'erreur", () => {
    const p = { ...pret({ sansEcheancier: true }), dureeMois: 0 };
    expect(echeancesDuPretDette(p)).toEqual([]);
  });
});

describe("etatPretDette", () => {
  it("prêt neuf : rien de remboursé, prochaine échéance = la première", () => {
    const e = etatPretDette(pret({}), NOV_2026);
    expect(e.capitalRembourse).toBe(0);
    expect(e.progression).toBe(0);
    expect(e.prochaine?.numero).toBe(1);
    expect(e.prochaine?.etat).toBe("a_venir");
    expect(e.interetsPayes).toBe(0);
    expect(e.nbPayees).toBe(0);
    expect(e.nbRestantes).toBe(12);
    expect(e.moisFin).toBe(NOV_2026 + 12);
    expect(e.enCours).toBe(true);
  });

  it("intérêts payés + restants = coût total des intérêts, en centimes entiers", () => {
    const p = pret({ payees: 5, capital: 1_234_567, taux: 0.0437, duree: 37 });
    const e = etatPretDette(p, NOV_2026 + 5);
    const total = p.echeances.reduce((s, x) => s + x.interets, 0);
    expect(e.interetsPayes + e.interetsRestants).toBe(total);
    expect(e.coutTotalInterets).toBe(total);
    expect(Number.isInteger(e.interetsPayes)).toBe(true);
    expect(e.capitalRembourse).toBe(p.capitalInitial - p.capitalRestant);
    expect(e.progression).toBeCloseTo((p.capitalInitial - p.capitalRestant) / p.capitalInitial, 10);
    expect(e.prochaine?.numero).toBe(6);
  });

  it("une échéance passée non payée est « en retard » et reste la prochaine", () => {
    const e = etatPretDette(pret({ payees: 1 }), NOV_2026 + 4);
    expect(e.prochaine?.numero).toBe(2);
    expect(e.prochaine?.etat).toBe("en_retard");
    // échéances 2 et 3 (fin de janvier et février) en retard ; la 4 tombe à la fin du mois en cours
    expect(e.nbEnRetard).toBe(2);
    expect(e.echeances[3]!.etat).toBe("a_venir");
  });

  it("l'échéance du mois en cours est à venir (payée à la fin du mois)", () => {
    const e = etatPretDette(pret({}), NOV_2026 + 1);
    expect(e.prochaine?.etat).toBe("a_venir");
    expect(e.nbEnRetard).toBe(0);
  });

  it("prêt soldé : progression 1, pas de prochaine échéance", () => {
    const e = etatPretDette(pret({ payees: 12 }), NOV_2026 + 13);
    expect(e.progression).toBe(1);
    expect(e.prochaine).toBeNull();
    expect(e.enCours).toBe(false);
    expect(e.interetsRestants).toBe(0);
  });

  it("progression bornée entre 0 et 1 même si les données sont incohérentes", () => {
    const p = { ...pret({}), capitalRestant: centimes(2_000_000) };
    expect(etatPretDette(p, NOV_2026).progression).toBe(0);
  });
});

describe("calendrierEcheancesDette", () => {
  it("regroupe les échéances de plusieurs prêts par mois, sur N mois", () => {
    const a = etatPretDette(pret({ id: "a" }), NOV_2026);
    const b = etatPretDette(pret({ id: "b", capital: 600_000, duree: 6, moisDebut: NOV_2026 + 2 }), NOV_2026);
    const cal = calendrierEcheancesDette([a, b], NOV_2026, 12);
    expect(cal).toHaveLength(12);
    expect(cal[0]!.mois).toBe(NOV_2026 + 1);
    expect(cal[0]!.lignes).toHaveLength(1);
    expect(cal[2]!.lignes.map((l) => l.pretId)).toEqual(["a", "b"]);
    const m = cal[2]!;
    expect(m.total).toBe(m.lignes.reduce((s, l) => s + l.mensualite, 0));
    expect(m.capital + m.interets).toBe(m.total);
    expect(cal[11]!.mois).toBe(NOV_2026 + 12);
  });

  it("ne garde que les mois de la fenêtre, et met les retards en tête", () => {
    const a = etatPretDette(pret({ id: "a", duree: 24, payees: 1 }), NOV_2026 + 3);
    const cal = calendrierEcheancesDette([a], NOV_2026 + 3, 3);
    expect(cal.map((c) => c.mois)).toEqual([NOV_2026 + 2, NOV_2026 + 3, NOV_2026 + 4, NOV_2026 + 5]);
    expect(cal[0]!.enRetard).toBe(true);
    expect(cal[1]!.enRetard).toBe(false);
  });

  it("ignore les prêts soldés et les échéances payées ; vide sans prêt", () => {
    const solde = etatPretDette(pret({ payees: 12 }), NOV_2026 + 13);
    expect(calendrierEcheancesDette([solde], NOV_2026 + 13, 12)).toEqual([]);
    expect(calendrierEcheancesDette([], NOV_2026, 12)).toEqual([]);
  });
});

describe("profilRemboursementDette", () => {
  it("une barre par échéance tant qu'il y en a peu", () => {
    const e = etatPretDette(pret({ payees: 2 }), NOV_2026 + 2);
    const p = profilRemboursementDette(e.echeances, 24);
    expect(p.parAnnee).toBe(false);
    expect(p.barres).toHaveLength(12);
    expect(p.barres[0]!.passee).toBe(true);
    expect(p.barres[2]!.passee).toBe(false);
    expect(p.barres[0]!.capital + p.barres[0]!.interets).toBe(e.echeances[0]!.mensualite);
  });

  it("regroupe par année civile au-delà du maximum, sans perdre un centime", () => {
    const e = etatPretDette(pret({ duree: 60, capital: 3_000_000 }), NOV_2026);
    const p = profilRemboursementDette(e.echeances, 24);
    expect(p.parAnnee).toBe(true);
    // déc. 2026 → nov. 2031 : 6 années civiles
    expect(p.barres.map((b) => b.annee)).toEqual([2026, 2027, 2028, 2029, 2030, 2031]);
    const capital = p.barres.reduce((s, b) => s + b.capital, 0);
    expect(capital).toBe(3_000_000);
    const interets = p.barres.reduce((s, b) => s + b.interets, 0);
    expect(interets).toBe(e.coutTotalInterets);
  });

  it("sans mois connus, regroupe par 12 échéances", () => {
    const e = etatPretDette(pret({ duree: 30, moisDebut: null }), NOV_2026);
    const p = profilRemboursementDette(e.echeances, 24);
    expect(p.barres.map((b) => [b.premierNumero, b.dernierNumero])).toEqual([
      [1, 12],
      [13, 24],
      [25, 30],
    ]);
    expect(p.barres[0]!.annee).toBeNull();
  });

  it("aucun échéancier : aucune barre", () => {
    expect(profilRemboursementDette([], 24).barres).toEqual([]);
  });
});

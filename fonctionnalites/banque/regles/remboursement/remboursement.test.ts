import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { enregistrer, enEquilibre, planComptableV1, soldeCompte } from "../../../../noyau/regles/comptabilite/index.js";
import type { EcritureComptable, GrandLivre } from "../../../../noyau/regles/comptabilite/types.js";
import type { Pret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, idPret, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import { enregistrerDeblocagePret, genererEcheancier } from "../calculs.js";
import {
  echeanceDuMois,
  echeancesRestantes,
  evaluerReport,
  incidentsEnCours,
  indemniteAnticipe,
  lignesEcheancier,
  reglesRemboursementDepuis,
  simulerRemboursementAnticipe,
  traiterPretsFinDeMois,
  type ReglesRemboursement,
} from "./index.js";

const regles = reglesRemboursementDepuis(chargerParametresV1());
const DEBUT = 24_300;

function pret(partiel: Partial<Pret> = {}): Pret {
  return {
    id: idPret("p1"),
    objet: "equipement",
    capitalInitial: centimes(1_200_000),
    capitalRestant: centimes(1_200_000),
    tauxAnnuel: 0.06,
    dureeTotaleMois: 24,
    moisDebut: moisJeu(DEBUT),
    ...partiel,
  };
}

/** Prêt après `n` échéances payées par le moteur, à trésorerie confortable. */
function apresEcheances(p: Pret, n: number): Pret {
  let courant = p;
  for (let k = 1; k <= n; k++) {
    const r = traiterPretsFinDeMois({
      prets: [courant],
      tresorerie: 100_000_000,
      mois: moisJeu(p.moisDebut + k),
      regles,
    });
    courant = r.prets[0]!;
  }
  return courant;
}

function equilibree(e: EcritureComptable): boolean {
  const d = e.lignes.filter((l) => l.sens === "debit").reduce((s, l) => s + l.montant, 0);
  const c = e.lignes.filter((l) => l.sens === "credit").reduce((s, l) => s + l.montant, 0);
  return d === c && d > 0;
}

/** Grand livre : déblocage du prêt puis toutes les écritures données ; actif = passif à chaque pas. */
function grandLivre(p: Pret, ecritures: readonly EcritureComptable[]): GrandLivre {
  let gl = enregistrerDeblocagePret(planComptableV1(), { idEcriture: "deblocage", mois: p.moisDebut, capital: p.capitalInitial });
  for (const e of ecritures) {
    gl = enregistrer(gl, e);
    expect(enEquilibre(gl)).toBe(true);
  }
  return gl;
}

describe("paramètres du chantier B", () => {
  it("lit les valeurs sourcées", () => {
    expect(regles.anticipe.indemniteTaux).toBe(0.03);
    expect(regles.anticipe.indemnitePlafondMoisInterets).toBe(6);
    expect(regles.report.maxParPret).toBe(2);
    expect(regles.incident.nombreAvantDecheance).toBe(3);
    expect(regles.incident.decouvertAutorise).toBe(500_000);
  });

  it("refuse un paramètre manquant", () => {
    const params = { ...chargerParametresV1() };
    delete (params as Record<string, unknown>)["pret_incident_penalite_taux"];
    expect(() => reglesRemboursementDepuis(params)).toThrow(/pret_incident_penalite_taux/);
  });
});

describe("échéancier en cours", () => {
  it("sans opération, c'est l'échéancier d'origine, numéroté et daté", () => {
    const p = pret();
    const lignes = lignesEcheancier(p);
    expect(lignes.map((l) => l.montant)).toEqual(genererEcheancier(p.capitalInitial, 0.06, 24).map((e) => e.montant));
    expect(lignes[0]).toMatchObject({ numero: 1, mois: DEBUT + 1 });
    expect(echeanceDuMois(p, DEBUT)).toBeNull();
    expect(echeanceDuMois(p, DEBUT + 1)?.numero).toBe(1);
  });

  it("une échéance payée ne revient jamais", () => {
    const p = apresEcheances(pret(), 1);
    expect(echeanceDuMois(p, DEBUT + 1)).toBeNull();
    expect(echeancesRestantes(p, DEBUT + 1)[0]?.numero).toBe(2);
  });
});

describe("remboursement anticipé", () => {
  const p = apresEcheances(pret(), 3);
  const mois = DEBUT + 4;

  it("total : solde le prêt, indemnité de 3 %, économie = intérêts restants", () => {
    const s = simulerRemboursementAnticipe(p, { total: true }, { mois, tresorerie: 5_000_000 }, regles);
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const restantes = echeancesRestantes(p, mois);
    expect(s.montant).toBe(p.capitalRestant);
    expect(s.indemnite).toBe(Math.round(p.capitalRestant * 0.03));
    expect(s.economieInterets).toBe(restantes.reduce((t, l) => t + l.interets, 0));
    expect(s.gainNet).toBe(s.economieInterets - s.indemnite);
    expect(s.pretApres.capitalRestant).toBe(0);
    expect(s.echeancier.lignes).toHaveLength(0);
    expect(s.mensualiteApres).toBe(0);
    expect(equilibree(s.ecriture)).toBe(true);
    expect(s.ecriture.lignes).toEqual([
      { compte: "164", sens: "debit", montant: p.capitalRestant },
      { compte: "668", sens: "debit", montant: s.indemnite },
      { compte: "512", sens: "credit", montant: s.sortieTresorerie },
    ]);
    // Le prêt soldé n'a plus d'échéance ; le 164 retombe à zéro.
    const fin = traiterPretsFinDeMois({ prets: [s.pretApres], tresorerie: 0, mois: moisJeu(mois), regles });
    expect(fin.ecritures).toHaveLength(0);
    const gl = grandLivre(pret(), [...echeancesDe(pret(), 3), s.ecriture]);
    expect(soldeCompte(gl, "164")).toBe(0);
  });

  it("indemnité plafonnée à 6 mois d'intérêts quand le taux est bas", () => {
    // 2 % par an : 6 mois d'intérêts = 1 % du capital, sous les 3 %.
    expect(indemniteAnticipe(1_000_000, 0.02, regles)).toBe(10_000);
    expect(indemniteAnticipe(1_000_000, 0.12, regles)).toBe(30_000);
    expect(indemniteAnticipe(1_000_000, 0, regles)).toBe(0);
  });

  it("partiel « finir plus tôt » : même mensualité au plus, moins d'échéances, plus d'économie", () => {
    const duree = simulerRemboursementAnticipe(p, { montant: 300_000, mode: "duree" }, { mois, tresorerie: 5_000_000 }, regles);
    const mensu = simulerRemboursementAnticipe(p, { montant: 300_000, mode: "mensualite" }, { mois, tresorerie: 5_000_000 }, regles);
    expect(duree.ok && mensu.ok).toBe(true);
    if (!duree.ok || !mensu.ok) return;
    expect(duree.echeancesRestantesAvant).toBe(21);
    expect(duree.echeancesRestantesApres).toBeLessThan(21);
    expect(duree.mensualiteApres).toBeLessThanOrEqual(duree.mensualiteAvant);
    expect(mensu.echeancesRestantesApres).toBe(21);
    expect(mensu.mensualiteApres).toBeLessThan(mensu.mensualiteAvant);
    expect(duree.economieInterets).toBeGreaterThan(mensu.economieInterets);
    expect(duree.indemnite).toBe(mensu.indemnite);
    // L'échéancier recalculé rembourse exactement le capital restant, à partir de l'échéance due.
    for (const s of [duree, mensu]) {
      expect(s.echeancier.depuisNumero).toBe(4);
      expect(s.echeancier.lignes[0]).toMatchObject({ numero: 4, mois });
      expect(s.echeancier.lignes.reduce((t, l) => t + l.amortissement, 0)).toBe(s.capitalRestantApres);
      expect(s.echeancier.lignes.at(-1)!.capitalRestantApres).toBe(0);
      expect(s.pretApres.version).toBe(1);
    }
  });

  it("après un partiel, la fin de mois paie le nouvel échéancier", () => {
    const s = simulerRemboursementAnticipe(p, { montant: 300_000, mode: "mensualite" }, { mois, tresorerie: 5_000_000 }, regles);
    if (!s.ok) throw new Error(s.message);
    const fin = traiterPretsFinDeMois({ prets: [s.pretApres], tresorerie: 5_000_000, mois: moisJeu(mois), regles });
    expect(fin.echeancesPayees).toEqual([{ pretId: "p1", numero: 4 }]);
    expect(fin.ecritures[0]!.lignes[2]!.montant).toBe(s.mensualiteApres);
    // Tout l'échéancier jusqu'au bout : le 164 retombe exactement à zéro.
    let courant = s.pretApres;
    const ecritures: EcritureComptable[] = [...echeancesDe(pret(), 3), s.ecriture];
    for (let m = mois; m < mois + 30; m++) {
      const r = traiterPretsFinDeMois({ prets: [courant], tresorerie: 5_000_000, mois: moisJeu(m), regles });
      ecritures.push(...r.ecritures);
      courant = r.prets[0]!;
    }
    expect(courant.capitalRestant).toBe(0);
    expect(soldeCompte(grandLivre(pret(), ecritures), "164")).toBe(0);
  });

  it("le mois de la signature : l'échéancier repart de l'échéance n°1", () => {
    const s = simulerRemboursementAnticipe(pret(), { montant: 200_000 }, { mois: DEBUT, tresorerie: 5_000_000 }, regles);
    if (!s.ok) throw new Error(s.message);
    expect(s.echeancier.lignes[0]).toMatchObject({ numero: 1, mois: DEBUT + 1 });
  });

  it("refus motivés", () => {
    const ctx = { mois, tresorerie: 5_000_000 };
    const code = (d: Parameters<typeof simulerRemboursementAnticipe>[1], c = ctx) => {
      const s = simulerRemboursementAnticipe(p, d, c, regles);
      return s.ok ? "ok" : s.code;
    };
    expect(code({ montant: 0 })).toBe("montant_invalide");
    expect(code({ montant: 10.5 })).toBe("montant_invalide");
    expect(code({ montant: p.capitalRestant + 1 })).toBe("montant_trop_eleve");
    expect(code({ montant: 119_999 })).toBe("montant_trop_faible"); // 10 % de 12 000 €
    expect(code({ montant: 120_000 })).toBe("ok");
    expect(code({ total: true }, { mois, tresorerie: 100_000 })).toBe("tresorerie_insuffisante");
    const solde = simulerRemboursementAnticipe(p, { total: true }, ctx, regles);
    if (!solde.ok) throw new Error();
    expect(simulerRemboursementAnticipe(solde.pretApres, { total: true }, ctx, regles)).toMatchObject({
      ok: false,
      code: "pret_inactif",
    });
  });
});

describe("report d'échéance", () => {
  const situation = (mois: number) => ({ mois, statutEntreprise: "active" as const });

  it("refusé avant 3 échéances honorées", () => {
    const p = apresEcheances(pret(), 1);
    expect(evaluerReport(p, situation(DEBUT + 2), regles)).toMatchObject({ ok: false, code: "historique_insuffisant" });
  });

  it("accordé : rien à payer ce mois-ci, intérêts capitalisés, fin décalée d'un mois", () => {
    const p = apresEcheances(pret(), 3);
    const mois = DEBUT + 4;
    const d = evaluerReport(p, situation(mois), regles);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const interets = Math.round(p.capitalRestant * 0.005);
    expect(d.numeroReporte).toBe(4);
    expect(d.interetsCapitalises).toBe(interets);
    expect(d.pretApres.capitalRestant).toBe(p.capitalRestant + interets);
    expect(d.frais).toBe(5_000);
    expect(d.finApres).toBe(d.finAvant + 1);
    expect(d.mensualiteApres).toBeGreaterThan(d.mensualiteAvant);
    expect(d.coutTotal).toBe(d.frais + d.surcoutInterets);
    expect(d.surcoutInterets).toBeGreaterThan(interets);
    expect(d.reportsRestants).toBe(1);
    expect(d.echeancier).toMatchObject({ depuisNumero: 5, numeroMarque: 4, statutMarque: "reportee" });
    expect(equilibree(d.ecriture)).toBe(true);

    // Fin du mois : rien n'est prélevé ; le mois suivant, l'échéance n°5 est payée.
    const fin = traiterPretsFinDeMois({ prets: [d.pretApres], tresorerie: 0, mois: moisJeu(mois), regles });
    expect(fin.ecritures).toHaveLength(0);
    expect(fin.incidents).toHaveLength(0);
    const suivant = traiterPretsFinDeMois({ prets: [d.pretApres], tresorerie: 5_000_000, mois: moisJeu(mois + 1), regles });
    expect(suivant.echeancesPayees).toEqual([{ pretId: "p1", numero: 5 }]);

    // Un second report le même mois : plus d'échéance due ce mois-ci.
    expect(evaluerReport(d.pretApres, situation(mois), regles)).toMatchObject({ ok: false, code: "pas_d_echeance_ce_mois" });
  });

  it("au plus 2 reports par prêt", () => {
    const p = { ...apresEcheances(pret(), 5), reportsAccordes: 2 };
    expect(evaluerReport(p, situation(DEBUT + 6), regles)).toMatchObject({ ok: false, code: "trop_de_reports" });
  });

  it("refusé après 2 impayés, en difficulté, ou avec une note trop faible", () => {
    const p = apresEcheances(pret(), 5);
    const mois = DEBUT + 6;
    expect(evaluerReport({ ...p, incidents: 2 }, situation(mois), regles)).toMatchObject({ code: "incidents" });
    expect(evaluerReport({ ...p, incidents: 1 }, situation(mois), regles).ok).toBe(true);
    expect(evaluerReport(p, { mois, statutEntreprise: "en_difficulte" }, regles)).toMatchObject({
      code: "entreprise_en_difficulte",
    });
    const note = (score: number) => ({ lettre: "D" as const, score, facteurs: [] });
    expect(evaluerReport(p, { ...situation(mois), note: note(20) }, regles)).toMatchObject({ code: "note_insuffisante" });
    expect(evaluerReport(p, { ...situation(mois), note: note(60) }, regles).ok).toBe(true);
  });
});

/** Écritures des `n` premières échéances d'un prêt payées à l'heure. */
function echeancesDe(p: Pret, n: number): EcritureComptable[] {
  const out: EcritureComptable[] = [];
  let courant = p;
  for (let k = 1; k <= n; k++) {
    const r = traiterPretsFinDeMois({ prets: [courant], tresorerie: 100_000_000, mois: moisJeu(p.moisDebut + k), regles });
    out.push(...r.ecritures);
    courant = r.prets[0]!;
  }
  return out;
}

describe("incidents de paiement en fin de mois", () => {
  const r: ReglesRemboursement = regles;

  it("payée tant que la trésorerie reste au-dessus du découvert autorisé (même écriture qu'avant)", () => {
    const p = pret();
    const ligne = lignesEcheancier(p)[0]!;
    const res = traiterPretsFinDeMois({
      prets: [p],
      tresorerie: -500_000 + ligne.montant,
      mois: moisJeu(DEBUT + 1),
      regles: r,
    });
    expect(res.incidents).toHaveLength(0);
    expect(res.ecritures).toEqual([
      {
        id: `echeance_${DEBUT + 1}_p1`,
        mois: DEBUT + 1,
        libelle: "Échéance prêt n°1",
        lignes: [
          { compte: "164", sens: "debit", montant: ligne.amortissement },
          { compte: "661", sens: "debit", montant: ligne.interets },
          { compte: "512", sens: "credit", montant: ligne.montant },
        ],
      },
    ]);
    // Un prêt d'avant le chantier B garde exactement sa forme.
    expect(res.prets[0]).toEqual({ ...p, capitalRestant: ligne.capitalRestantApres });
  });

  it("impayée au-delà : intérêts capitalisés, pénalité de 7 %, échéancier décalé, avertissement", () => {
    const p = pret();
    const ligne = lignesEcheancier(p)[0]!;
    const res = traiterPretsFinDeMois({
      prets: [p],
      tresorerie: -500_000 + ligne.montant - 1,
      mois: moisJeu(DEBUT + 1),
      regles: r,
    });
    expect(res.echeancesPayees).toHaveLength(0);
    const interets = Math.round(1_200_000 * 0.005);
    const penalite = Math.round(ligne.montant * 0.07);
    expect(res.incidents).toEqual([
      {
        pretId: "p1",
        objet: "equipement",
        numero: 1,
        montantEcheance: ligne.montant,
        interetsCapitalises: interets,
        penalite,
        incidentsApres: 1,
        avantDecheance: 2,
      },
    ]);
    expect(res.ecritures[0]!.lignes).toEqual([
      { compte: "661", sens: "debit", montant: interets },
      { compte: "164", sens: "credit", montant: interets },
      { compte: "668", sens: "debit", montant: penalite },
      { compte: "512", sens: "credit", montant: penalite },
    ]);
    const apres = res.prets[0]!;
    expect(apres.capitalRestant).toBe(1_200_000 + interets);
    expect(apres.incidents).toBe(1);
    expect(res.echeanciersModifies[0]).toMatchObject({ depuisNumero: 2, numeroMarque: 1, statutMarque: "impayee" });
    expect(res.echeanciersModifies[0]!.lignes[0]).toMatchObject({ numero: 2, mois: DEBUT + 2 });
    expect(res.evenements[0]).toMatchObject({ type: "impaye", cle: `pret_impaye_${DEBUT + 1}_p1` });
    expect(res.explications[0]!.cle).toBe("pret_impaye");
    expect(incidentsEnCours(res.prets)).toBe(1);
  });

  it("six échéances payées à l'heure effacent un impayé", () => {
    let p: Pret = { ...pret(), incidents: 1, echeancesALHeure: 0 };
    const evenements: string[] = [];
    for (let k = 1; k <= 6; k++) {
      const res = traiterPretsFinDeMois({ prets: [p], tresorerie: 10_000_000, mois: moisJeu(DEBUT + k), regles: r });
      evenements.push(...res.evenements.map((e) => e.type));
      p = res.prets[0]!;
    }
    expect(p.incidents).toBe(0);
    expect(p.echeancesALHeure).toBe(0);
    expect(evenements).toEqual(["incident_efface"]);
  });

  it("trois impayés : déchéance du terme ; rien n'est prélevé sous zéro, tout reste dû au 164", () => {
    let p = pret();
    const ecritures: EcritureComptable[] = [];
    const tous: ReturnType<typeof traiterPretsFinDeMois>[] = [];
    for (let k = 1; k <= 4; k++) {
      const res = traiterPretsFinDeMois({ prets: [p], tresorerie: -1_000_000, mois: moisJeu(DEBUT + k), regles: r });
      tous.push(res);
      ecritures.push(...res.ecritures);
      p = res.prets[0]!;
    }
    expect(tous.map((t) => t.incidents[0]?.avantDecheance)).toEqual([2, 1, 0, undefined]);
    const decheance = tous[2]!;
    const avant = tous[1]!.prets[0]!;
    const interets = Math.round(avant.capitalRestant * 0.005);
    const indemnite = Math.round(avant.capitalRestant * 0.07);
    const total = avant.capitalRestant + interets + indemnite;
    expect(decheance.pretsDechus).toEqual([
      {
        pretId: "p1",
        objet: "equipement",
        mois: DEBUT + 3,
        motif: "impayes",
        capitalExigible: avant.capitalRestant,
        interets,
        indemnite,
        totalExige: total,
        preleve: 0,
        resteDu: total,
      },
    ]);
    // Trésorerie déjà négative : le prêteur ne prélève rien, toute la créance reste au 164.
    expect(p.capitalRestant).toBe(total);
    expect(p.dechuAuMois).toBe(DEBUT + 3);
    expect(p.montantExige).toBe(total);
    expect(decheance.explications[0]!.cle).toBe("pret_decheance");
    expect(decheance.ecritures.flatMap((e) => e.lignes).filter((l) => l.compte === "512")).toEqual([]);
    // Le mois suivant, plus rien : le prêt est en défaut.
    expect(tous[3]!.ecritures).toHaveLength(0);
    for (const e of ecritures) expect(equilibree(e)).toBe(true);
    expect(soldeCompte(grandLivre(pret(), ecritures), "164")).toBe(total);
  });

  it("déchéance avec une trésorerie partielle : le prêteur prend ce qu'il y a, jamais plus", () => {
    const p: Pret = { ...pret(), incidents: 2 };
    // Sans découvert autorisé, 300 € en caisse ne paient pas l'échéance (~532 €) : 3e impayé,
    // déchéance ; la banque ne prélève que ces 300 €.
    const res = traiterPretsFinDeMois({ prets: [p], tresorerie: 30_000, mois: moisJeu(DEBUT + 1), regles: {
      ...r,
      incident: { ...r.incident, decouvertAutorise: centimes(0) },
    } });
    const d = res.pretsDechus[0]!;
    expect(d.preleve).toBe(30_000);
    expect(d.resteDu).toBe(d.totalExige - 30_000);
    expect(res.prets[0]!.capitalRestant).toBe(d.resteDu);
    const net512 = res.ecritures.flatMap((e) => e.lignes).filter((l) => l.compte === "512")
      .reduce((s, l) => s + (l.sens === "debit" ? l.montant : -l.montant), 0);
    expect(net512).toBe(-30_000);
    for (const e of res.ecritures) expect(equilibree(e)).toBe(true);
  });

  it("plusieurs prêts : le second est impayé si le premier a consommé la marge", () => {
    const a = pret();
    const b = pret({ id: idPret("p2") });
    const m = lignesEcheancier(a)[0]!.montant;
    const res = traiterPretsFinDeMois({ prets: [a, b], tresorerie: -500_000 + m, mois: moisJeu(DEBUT + 1), regles: r });
    expect(res.echeancesPayees.map((e) => e.pretId)).toEqual(["p1"]);
    expect(res.incidents.map((i) => i.pretId)).toEqual(["p2"]);
  });

  it("garde-fou du banc d'essai : capital restant dû = solde du 164, quelle que soit l'histoire", () => {
    let p = pret();
    const ecritures: EcritureComptable[] = [];
    const tresos = [10_000_000, -2_000_000, 10_000_000, 10_000_000, -2_000_000, 10_000_000];
    tresos.forEach((t, k) => {
      const res = traiterPretsFinDeMois({ prets: [p], tresorerie: t, mois: moisJeu(DEBUT + k + 1), regles: r });
      ecritures.push(...res.ecritures);
      p = res.prets[0]!;
    });
    const s = simulerRemboursementAnticipe(p, { montant: 300_000 }, { mois: DEBUT + 7, tresorerie: 10_000_000 }, r);
    if (!s.ok) throw new Error(s.message);
    ecritures.push(s.ecriture);
    expect(soldeCompte(grandLivre(pret(), ecritures), "164")).toBe(s.pretApres.capitalRestant);
  });
});

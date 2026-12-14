import type { ObjetPret } from "../../../../noyau/regles/types/entreprise.js";
import { estMoisCalendaire } from "../../../../noyau/regles/moteur/temps.js";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier } from "../calculs.js";

// Chantier A (« Ma dette ») : état de chaque prêt, calendrier consolidé et profil de
// remboursement. Fonctions pures ; les données viennent de loans et loan_schedules.

export type StatutPretDette = "actif" | "solde" | "defaut";

/** Une ligne de l'échéancier, telle qu'enregistrée (loan_schedules). */
export type EcheanceDette = {
  readonly numero: number;
  /** Mois de jeu où l'échéance est payée (à la fin du mois) ; null si inconnu. */
  readonly mois: number | null;
  readonly mensualite: Centimes;
  readonly interets: Centimes;
  readonly amortissement: Centimes;
  readonly capitalRestantApres: Centimes;
  readonly payee: boolean;
};

/** Un prêt (loans) et son échéancier. */
export type PretDette = {
  readonly id: string;
  readonly objet: ObjetPret | null;
  readonly statut: StatutPretDette;
  readonly capitalInitial: Centimes;
  readonly capitalRestant: Centimes;
  readonly tauxAnnuel: number;
  readonly dureeMois: number;
  /** Mois de jeu de la signature ; l'échéance n tombe à la fin du mois moisDebut + n. */
  readonly moisDebut: number | null;
  readonly echeances: readonly EcheanceDette[];
};

/** payee ; en_retard : non payée alors que son mois est passé ; a_venir : le reste. */
export type EtatEcheanceDette = "payee" | "en_retard" | "a_venir";

export type EcheanceSuivieDette = EcheanceDette & { readonly etat: EtatEcheanceDette };

export type EtatPretDette = {
  readonly pret: PretDette;
  /** Échéancier complet, trié par numéro, mois complétés. */
  readonly echeances: readonly EcheanceSuivieDette[];
  readonly capitalRembourse: Centimes;
  /** Part du capital remboursée, de 0 à 1. */
  readonly progression: number;
  readonly interetsPayes: Centimes;
  readonly interetsRestants: Centimes;
  readonly coutTotalInterets: Centimes;
  readonly nbPayees: number;
  readonly nbRestantes: number;
  readonly nbEnRetard: number;
  /** Première échéance non payée (en retard ou à venir) ; null si tout est payé. */
  readonly prochaine: EcheanceSuivieDette | null;
  /** Mois de la dernière échéance ; null si inconnu. */
  readonly moisFin: number | null;
  /** Le prêt court encore : ni soldé, ni capital restant nul. */
  readonly enCours: boolean;
};

/**
 * Échéancier d'un prêt : celui enregistré, trié et complété (mois manquant = début + numéro),
 * ou, s'il manque, recalculé comme à la clôture ; une échéance recalculée est comptée payée
 * si le capital restant après elle est encore supérieur ou égal au capital restant dû.
 */
export function echeancesDuPretDette(pret: PretDette): readonly EcheanceDette[] {
  const moisDe = (numero: number, mois: number | null) =>
    mois ?? (pret.moisDebut === null ? null : pret.moisDebut + numero);

  if (pret.echeances.length > 0) {
    return [...pret.echeances]
      .sort((a, b) => a.numero - b.numero)
      .map((e) => ({ ...e, mois: moisDe(e.numero, e.mois) }));
  }
  if (pret.capitalInitial <= 0 || !Number.isInteger(pret.dureeMois) || pret.dureeMois <= 0 || pret.tauxAnnuel < 0) {
    return [];
  }
  return genererEcheancier(pret.capitalInitial, pret.tauxAnnuel, pret.dureeMois).map((e) => ({
    numero: e.numero,
    mois: moisDe(e.numero, null),
    mensualite: e.montant,
    interets: e.interets,
    amortissement: e.amortissement,
    capitalRestantApres: e.capitalRestantApres,
    payee: e.capitalRestantApres >= pret.capitalRestant,
  }));
}

function etatEcheance(e: EcheanceDette, moisCourant: number): EtatEcheanceDette {
  if (e.payee) return "payee";
  return e.mois !== null && e.mois < moisCourant ? "en_retard" : "a_venir";
}

export function etatPretDette(pret: PretDette, moisCourant: number): EtatPretDette {
  const echeances: EcheanceSuivieDette[] = echeancesDuPretDette(pret).map((e) => ({
    ...e,
    etat: etatEcheance(e, moisCourant),
  }));
  let interetsPayes = 0;
  let interetsRestants = 0;
  let nbPayees = 0;
  let nbEnRetard = 0;
  for (const e of echeances) {
    if (e.etat === "payee") {
      interetsPayes += e.interets;
      nbPayees += 1;
    } else {
      interetsRestants += e.interets;
      if (e.etat === "en_retard") nbEnRetard += 1;
    }
  }
  const initial = Math.max(0, pret.capitalInitial);
  const rembourse = Math.min(initial, Math.max(0, initial - pret.capitalRestant));
  const enCours = pret.statut !== "solde" && pret.capitalRestant > 0;
  const derniere = echeances[echeances.length - 1];
  return {
    pret,
    echeances,
    capitalRembourse: centimes(rembourse),
    progression: initial > 0 ? rembourse / initial : 0,
    interetsPayes: centimes(interetsPayes),
    interetsRestants: centimes(interetsRestants),
    coutTotalInterets: centimes(interetsPayes + interetsRestants),
    nbPayees,
    nbRestantes: echeances.length - nbPayees,
    nbEnRetard,
    prochaine: enCours ? (echeances.find((e) => e.etat !== "payee") ?? null) : null,
    moisFin: derniere?.mois ?? null,
    enCours,
  };
}

// ---------------------------------------------------------------------------
// Calendrier consolidé
// ---------------------------------------------------------------------------

export type LigneCalendrierDette = {
  readonly pretId: string;
  readonly objet: ObjetPret | null;
  readonly numero: number;
  readonly mensualite: Centimes;
  readonly interets: Centimes;
  readonly amortissement: Centimes;
  readonly enRetard: boolean;
};

export type MoisCalendrierDette = {
  readonly mois: number;
  readonly total: Centimes;
  readonly interets: Centimes;
  readonly capital: Centimes;
  /** Au moins une échéance de ce mois est en retard. */
  readonly enRetard: boolean;
  readonly lignes: readonly LigneCalendrierDette[];
};

/**
 * Échéances non payées des prêts en cours, regroupées par mois : toutes celles en retard,
 * puis les `nbMois` prochains mois qui ont au moins une échéance. Les échéances sans mois
 * connu sont ignorées.
 */
export function calendrierEcheancesDette(
  etats: readonly EtatPretDette[],
  moisCourant: number,
  nbMois: number,
): readonly MoisCalendrierDette[] {
  const parMois = new Map<number, LigneCalendrierDette[]>();
  for (const etat of etats) {
    if (!etat.enCours) continue;
    for (const e of etat.echeances) {
      if (e.etat === "payee" || e.mois === null) continue;
      const lignes = parMois.get(e.mois) ?? [];
      lignes.push({
        pretId: etat.pret.id,
        objet: etat.pret.objet,
        numero: e.numero,
        mensualite: e.mensualite,
        interets: e.interets,
        amortissement: e.amortissement,
        enRetard: e.etat === "en_retard",
      });
      parMois.set(e.mois, lignes);
    }
  }
  const mois = [...parMois.keys()].sort((a, b) => a - b);
  const retards = mois.filter((m) => m < moisCourant);
  const suivants = mois.filter((m) => m >= moisCourant).slice(0, Math.max(0, Math.trunc(nbMois)));
  return [...retards, ...suivants].map((m) => {
    const lignes = parMois.get(m)!;
    const total = lignes.reduce((s, l) => s + l.mensualite, 0);
    const interets = lignes.reduce((s, l) => s + l.interets, 0);
    const capital = lignes.reduce((s, l) => s + l.amortissement, 0);
    return {
      mois: m,
      total: centimes(total),
      interets: centimes(interets),
      capital: centimes(capital),
      enRetard: lignes.some((l) => l.enRetard),
      lignes,
    };
  });
}

// ---------------------------------------------------------------------------
// Profil capital / intérêts (graphique empilé)
// ---------------------------------------------------------------------------

export type BarreRemboursementDette = {
  readonly premierNumero: number;
  readonly dernierNumero: number;
  /** Mois de la première et de la dernière échéance de la barre ; null si inconnus. */
  readonly premierMois: number | null;
  readonly dernierMois: number | null;
  /** Année civile de la barre quand on regroupe par année ; null sinon. */
  readonly annee: number | null;
  readonly capital: Centimes;
  readonly interets: Centimes;
  /** Toutes les échéances de la barre sont payées. */
  readonly passee: boolean;
};

export type ProfilRemboursementDette = {
  readonly parAnnee: boolean;
  readonly barres: readonly BarreRemboursementDette[];
};

/**
 * Capital et intérêts par échéance ; au-delà de `maxBarres` échéances, regroupés par année
 * civile (ou par paquets de 12 échéances si les mois ne sont pas sur le calendrier réel).
 */
export function profilRemboursementDette(
  echeances: readonly EcheanceSuivieDette[],
  maxBarres: number,
): ProfilRemboursementDette {
  if (echeances.length <= maxBarres) {
    return {
      parAnnee: false,
      barres: echeances.map((e) => ({
        premierNumero: e.numero,
        dernierNumero: e.numero,
        premierMois: e.mois,
        dernierMois: e.mois,
        annee: null,
        capital: e.amortissement,
        interets: e.interets,
        passee: e.etat === "payee",
      })),
    };
  }
  const calendaire = echeances.every((e) => e.mois !== null && estMoisCalendaire(e.mois));
  const groupes = new Map<number, EcheanceSuivieDette[]>();
  echeances.forEach((e, i) => {
    const cle = calendaire ? Math.floor(e.mois! / 12) : Math.floor(i / 12);
    const g = groupes.get(cle) ?? [];
    g.push(e);
    groupes.set(cle, g);
  });
  return {
    parAnnee: true,
    barres: [...groupes.entries()]
      .sort(([a], [b]) => a - b)
      .map(([cle, g]) => ({
        premierNumero: g[0]!.numero,
        dernierNumero: g[g.length - 1]!.numero,
        premierMois: g[0]!.mois,
        dernierMois: g[g.length - 1]!.mois,
        annee: calendaire ? cle : null,
        capital: centimes(g.reduce((s, e) => s + e.amortissement, 0)),
        interets: centimes(g.reduce((s, e) => s + e.interets, 0)),
        passee: g.every((e) => e.etat === "payee"),
      })),
  };
}

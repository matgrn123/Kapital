import { debutDuMoisMs, estMoisCalendaire, finDuMoisMs } from "../../../../noyau/regles/moteur/temps.js";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { ReglesDette, SeuilsRatioDette } from "./parametres.js";
import type { EtatPretDette } from "./prets.js";

// Chantier A (« Ma dette ») : vue d'ensemble de l'endettement. Fonctions pures ; les
// seuils viennent des paramètres dette_*, les chiffres du grand livre et des prêts.

const MOIS_PAR_AN = 12;

// ---------------------------------------------------------------------------
// Comptes : fonds propres, chiffre d'affaires, résultat d'exploitation
// ---------------------------------------------------------------------------

/** Une ligne d'écriture (ledger_entries), réduite à ce qui sert ici. */
export type LigneComptableDette = {
  readonly compte: string;
  readonly sens: "debit" | "credit";
  readonly montant: number;
  readonly mois: number;
};

export type AgregatsComptablesDette = {
  /** Capital social (101). */
  readonly capitalSocial: Centimes;
  /** Produits (7) − charges (6), depuis la création. */
  readonly resultatCumule: Centimes;
  /** Capital social + résultat cumulé (même définition que les indicateurs). */
  readonly fondsPropres: Centimes;
  /** Ventes (707) depuis le début de la fenêtre. */
  readonly chiffreAffaires: Centimes;
  /** Produits d'exploitation − charges d'exploitation depuis le début de la fenêtre. */
  readonly resultatExploitation: Centimes;
  /** Mois de la première écriture ; null sans écriture. */
  readonly premierMois: number | null;
};

/** Charges d'exploitation : 60 à 65 et dotations d'exploitation 681 (pas 66 financier, 67, 69 impôt). */
function estChargeExploitation(compte: string): boolean {
  return /^6[0-5]/.test(compte) || compte.startsWith("681");
}

/** Produits d'exploitation : 70 à 75 et reprises d'exploitation 781. */
function estProduitExploitation(compte: string): boolean {
  return /^7[0-5]/.test(compte) || compte.startsWith("781");
}

export function agregatsComptablesDette(
  lignes: readonly LigneComptableDette[],
  debutFenetre: number,
): AgregatsComptablesDette {
  let capital = 0;
  let resultatCumule = 0;
  let ca = 0;
  let rex = 0;
  let premierMois: number | null = null;
  for (const l of lignes) {
    const montant = Math.round(Number(l.montant));
    if (!Number.isFinite(montant)) continue;
    // Solde créditeur (passif, produits) : crédit − débit.
    const crediteur = l.sens === "credit" ? montant : -montant;
    if (premierMois === null || l.mois < premierMois) premierMois = l.mois;
    const classe = l.compte.charAt(0);
    if (l.compte === "101") capital += crediteur;
    if (classe === "6" || classe === "7") resultatCumule += crediteur;
    if (l.mois < debutFenetre) continue;
    if (l.compte === "707") ca += crediteur;
    if (estProduitExploitation(l.compte) || estChargeExploitation(l.compte)) rex += crediteur;
  }
  return {
    capitalSocial: centimes(capital),
    resultatCumule: centimes(resultatCumule),
    fondsPropres: centimes(capital + resultatCumule),
    chiffreAffaires: centimes(ca),
    resultatExploitation: centimes(rex),
    premierMois,
  };
}

// ---------------------------------------------------------------------------
// Période observée et annualisation
// ---------------------------------------------------------------------------

/** Part écoulée du mois `mois` à l'instant donné (heure du jeu), de 0 à 1. Ancien compteur : 1. */
export function fractionEcouleeDuMoisDette(mois: number, instantMs: number): number {
  if (!estMoisCalendaire(mois)) return 1;
  const debut = debutDuMoisMs(mois);
  const fin = finDuMoisMs(mois);
  return Math.min(1, Math.max(0, (instantMs - debut) / (fin - debut)));
}

export type PeriodeActiviteDette = {
  /** Premier mois pris en compte (les 12 derniers mois au plus, pas avant la création). */
  readonly debutFenetre: number;
  /** Durée observée, en mois (fractions comprises). */
  readonly dureeMois: number;
};

/**
 * Fenêtre des 12 derniers mois, sans remonter avant la création. Le mois en cours compte
 * pour sa part écoulée ; le mois de création, s'il est dans la fenêtre, pour sa part restante.
 */
export function periodeActiviteDette(p: {
  readonly moisCreation: number;
  readonly instantCreationMs: number;
  readonly moisCourant: number;
  readonly instantMs: number;
}): PeriodeActiviteDette {
  const debutFenetre = Math.max(p.moisCreation, p.moisCourant - (MOIS_PAR_AN - 1));
  const ecoule = fractionEcouleeDuMoisDette(p.moisCourant, p.instantMs);
  const avantCreation =
    debutFenetre === p.moisCreation && estMoisCalendaire(p.moisCreation)
      ? fractionEcouleeDuMoisDette(p.moisCreation, p.instantCreationMs)
      : 0;
  const duree = p.moisCourant - debutFenetre + ecoule - avantCreation;
  return { debutFenetre, dureeMois: Math.max(0, duree) };
}

export type ActiviteAnnuelleDette = {
  readonly chiffreAffaires: Centimes;
  readonly resultatExploitation: Centimes;
};

/** Chiffre d'affaires et résultat ramenés à 12 mois ; null si l'historique est trop court. */
export function activiteAnnualiseeDette(
  a: { readonly chiffreAffaires: number; readonly resultatExploitation: number; readonly dureeMois: number },
  regles: ReglesDette,
): ActiviteAnnuelleDette | null {
  if (!(a.dureeMois >= regles.historiqueMinMois)) return null;
  const k = MOIS_PAR_AN / a.dureeMois;
  return {
    chiffreAffaires: centimes(Math.round(a.chiffreAffaires * k)),
    resultatExploitation: centimes(Math.round(a.resultatExploitation * k)),
  };
}

// ---------------------------------------------------------------------------
// Ratios et verdict
// ---------------------------------------------------------------------------

/** sain, à surveiller, dangereux ; inconnu quand le ratio ne peut pas encore être calculé. */
export type NiveauDette = "sain" | "surveiller" | "dangereux" | "inconnu";

export type MotifRatioDette =
  | "sans_dette"
  | "calcule"
  | "fonds_propres_negatifs"
  | "resultat_negatif"
  | "chiffre_affaires_nul"
  | "historique_insuffisant";

export type RatioDette = {
  /** Valeur du ratio ; null s'il n'a pas de sens (dénominateur nul ou négatif, historique court). */
  readonly valeur: number | null;
  readonly niveau: NiveauDette;
  readonly motif: MotifRatioDette;
  readonly seuils: SeuilsRatioDette;
};

export const CLES_RATIOS_DETTE = ["detteSurFondsPropres", "anneesRemboursement", "partCaRemboursements"] as const;
export type CleRatioDette = (typeof CLES_RATIOS_DETTE)[number];

export type VerdictDette = NiveauDette | "sans_dette";

export function niveauRatioDette(valeur: number, seuils: SeuilsRatioDette): "sain" | "surveiller" | "dangereux" {
  if (valeur <= seuils.surveiller) return "sain";
  if (valeur <= seuils.danger) return "surveiller";
  return "dangereux";
}

export type EntreesSyntheseDette = {
  readonly etats: readonly EtatPretDette[];
  readonly fondsPropres: Centimes;
  /** null : historique trop court pour annualiser. */
  readonly activiteAnnuelle: ActiviteAnnuelleDette | null;
  readonly moisCourant: number;
};

export type SyntheseDette = {
  /** Capital restant dû des prêts en cours (actifs ou en défaut). */
  readonly detteTotale: Centimes;
  readonly nbPretsEnCours: number;
  /** Échéances non payées jusqu'à 11 mois après le mois courant (retards compris). */
  readonly remboursements12Mois: Centimes;
  readonly interets12Mois: Centimes;
  readonly capital12Mois: Centimes;
  readonly ratios: Readonly<Record<CleRatioDette, RatioDette>>;
  readonly verdict: VerdictDette;
  /** Ratios dont le niveau fait le verdict (vide si sain ou sans dette). */
  readonly ratiosEnCause: readonly CleRatioDette[];
};

function ratio(valeur: number | null, motif: MotifRatioDette, seuils: SeuilsRatioDette): RatioDette {
  if (motif === "sans_dette") return { valeur: 0, niveau: "sain", motif, seuils };
  if (motif === "historique_insuffisant") return { valeur: null, niveau: "inconnu", motif, seuils };
  if (valeur === null) return { valeur: null, niveau: "dangereux", motif, seuils };
  return { valeur, niveau: niveauRatioDette(valeur, seuils), motif, seuils };
}

const GRAVITE: Record<NiveauDette, number> = { inconnu: -1, sain: 0, surveiller: 1, dangereux: 2 };

export function syntheseDette(e: EntreesSyntheseDette, regles: ReglesDette): SyntheseDette {
  const enCours = e.etats.filter((s) => s.enCours);
  const dette = enCours.reduce((s, p) => s + Math.max(0, p.pret.capitalRestant), 0);
  const limite = e.moisCourant + MOIS_PAR_AN - 1;

  let total = 0;
  let interets = 0;
  let capital = 0;
  for (const etat of enCours) {
    let rang = 0;
    for (const ech of etat.echeances) {
      if (ech.etat === "payee") continue;
      const dansLaFenetre = ech.mois !== null ? ech.mois <= limite : rang < MOIS_PAR_AN;
      rang += 1;
      if (!dansLaFenetre) continue;
      total += ech.mensualite;
      interets += ech.interets;
      capital += ech.amortissement;
    }
  }

  const a = e.activiteAnnuelle;
  const sansDette = dette <= 0;
  const ratios: Record<CleRatioDette, RatioDette> = {
    detteSurFondsPropres: sansDette
      ? ratio(0, "sans_dette", regles.detteSurFondsPropres)
      : e.fondsPropres <= 0
        ? ratio(null, "fonds_propres_negatifs", regles.detteSurFondsPropres)
        : ratio(dette / e.fondsPropres, "calcule", regles.detteSurFondsPropres),
    anneesRemboursement: sansDette
      ? ratio(0, "sans_dette", regles.anneesRemboursement)
      : a === null
        ? ratio(null, "historique_insuffisant", regles.anneesRemboursement)
        : a.resultatExploitation <= 0
          ? ratio(null, "resultat_negatif", regles.anneesRemboursement)
          : ratio(dette / a.resultatExploitation, "calcule", regles.anneesRemboursement),
    partCaRemboursements: sansDette
      ? ratio(0, "sans_dette", regles.partCaRemboursements)
      : a === null
        ? ratio(null, "historique_insuffisant", regles.partCaRemboursements)
        : total <= 0
          ? ratio(0, "calcule", regles.partCaRemboursements)
          : a.chiffreAffaires <= 0
            ? ratio(null, "chiffre_affaires_nul", regles.partCaRemboursements)
            : ratio(total / a.chiffreAffaires, "calcule", regles.partCaRemboursements),
  };

  let verdict: VerdictDette = "sans_dette";
  let ratiosEnCause: CleRatioDette[] = [];
  if (!sansDette) {
    const pire = CLES_RATIOS_DETTE.reduce<NiveauDette>(
      (p, cle) => (GRAVITE[ratios[cle].niveau] > GRAVITE[p] ? ratios[cle].niveau : p),
      "inconnu",
    );
    verdict = pire;
    ratiosEnCause =
      pire === "surveiller" || pire === "dangereux" ? CLES_RATIOS_DETTE.filter((c) => ratios[c].niveau === pire) : [];
  }

  return {
    detteTotale: centimes(dette),
    nbPretsEnCours: enCours.length,
    remboursements12Mois: centimes(total),
    interets12Mois: centimes(interets),
    capital12Mois: centimes(capital),
    ratios,
    verdict,
    ratiosEnCause,
  };
}

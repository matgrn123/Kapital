import { resultat, soldeCompte, type GrandLivre } from "../../../../noyau/regles/comptabilite/index.js";
import type { Covenant, TypeCovenant } from "../types.js";
import type { ReglesCovenants } from "./regles.js";

// Chantier D : vérification des covenants en fin de mois (fonction pure). Un covenant est un
// engagement financier pris dans le contrat de prêt. Premier mois de manquement : avertissement ;
// au N-ième mois consécutif (paramètre), le prêteur peut exiger le remboursement immédiat
// (déchéance du terme, branchée avec le chantier B). Voir decisions/D-besoin-garanties.md.

/** Ce que les covenants mesurent, pour toute l'entreprise (tous prêts confondus). */
export type MesuresCovenants = {
  /** Emprunts restant dus (compte 164). */
  readonly detteFinanciere: number;
  /** Excédent brut d'exploitation sur un an (12 derniers mois, ramené à l'année). */
  readonly ebeAnnuel: number;
  /** Capital (101) + résultats cumulés. */
  readonly fondsPropres: number;
  /** Banque (512) en fin de mois. */
  readonly tresorerie: number;
};

/** « respecte » = sain, « proche » = à surveiller, « manque » = seuil franchi. */
export type StatutCovenant = "respecte" | "proche" | "manque";

export type ConstatCovenant = {
  readonly type: TypeCovenant;
  readonly seuil: number;
  /** Valeur mesurée ; null = ratio infini (dette avec un EBE ou des fonds propres nuls ou négatifs). */
  readonly valeur: number | null;
  /** Marge avant manquement, en part du seuil (0,3 = 30 % de marge ; négatif = manquement). */
  readonly marge: number;
  readonly statut: StatutCovenant;
};

function ratioMax(dette: number, base: number): number | null {
  if (dette <= 0) return 0;
  if (base <= 0) return null;
  return dette / base;
}

export function verifierCovenant(c: Covenant, m: MesuresCovenants, r: ReglesCovenants): ConstatCovenant {
  let valeur: number | null;
  let marge: number;
  if (c.type === "tresorerie_min") {
    valeur = m.tresorerie;
    marge = c.seuil > 0 ? (m.tresorerie - c.seuil) / c.seuil : m.tresorerie >= 0 ? 1 : -1;
  } else {
    valeur = ratioMax(m.detteFinanciere, c.type === "dette_sur_ebe_max" ? m.ebeAnnuel : m.fondsPropres);
    if (valeur === null) marge = -1;
    else marge = c.seuil > 0 ? (c.seuil - valeur) / c.seuil : valeur <= 0 ? 1 : -1;
  }
  marge = Math.max(-1, Math.min(1, marge));
  const statut: StatutCovenant = marge < 0 ? "manque" : marge < r.margeAlerte ? "proche" : "respecte";
  return { type: c.type, seuil: c.seuil, valeur, marge, statut };
}

export function verifierCovenants(
  covenants: readonly Covenant[],
  m: MesuresCovenants,
  r: ReglesCovenants,
): readonly ConstatCovenant[] {
  return covenants.map((c) => verifierCovenant(c, m, r));
}

export type ConsequenceCovenants = "aucune" | "avertissement" | "exigible";

export type SuiteCovenants = {
  readonly manquementsConsecutifs: number;
  readonly consequence: ConsequenceCovenants;
};

/**
 * Suite donnée par le prêteur aux constats du mois, à partir du nombre de mois de manquement
 * consécutifs déjà comptés pour ce prêt. Un mois sans manquement remet le compteur à zéro.
 */
export function suiteCovenants(
  manquementsConsecutifsAvant: number,
  constats: readonly ConstatCovenant[],
  r: ReglesCovenants,
): SuiteCovenants {
  if (!constats.some((c) => c.statut === "manque")) return { manquementsConsecutifs: 0, consequence: "aucune" };
  const n = Math.max(0, Math.trunc(manquementsConsecutifsAvant)) + 1;
  return { manquementsConsecutifs: n, consequence: n >= r.manquementsAvantExigibilite ? "exigible" : "avertissement" };
}

/** Comptes de l'excédent brut d'exploitation : produits 70 à 74, charges 60 à 65. */
function sensEbe(compte: string): 1 | -1 | 0 {
  if (/^7[0-4]/.test(compte)) return 1;
  if (/^6[0-5]/.test(compte)) return -1;
  return 0;
}

/**
 * Mesures à partir du grand livre COMPLET de l'entreprise (toutes les écritures depuis sa
 * création, celles de la clôture du mois comprises). L'EBE est pris sur les `moisEbe` derniers
 * mois jusqu'à `mois` inclus, ramené à 12 mois quand l'entreprise est plus jeune.
 */
export function mesuresCovenantsDepuisGrandLivre(gl: GrandLivre, mois: number, r: ReglesCovenants): MesuresCovenants {
  const debut = mois - r.moisEbe + 1;
  let ebe = 0;
  const moisVus = new Set<number>();
  for (const e of gl.ecritures) {
    if (e.mois < debut || e.mois > mois) continue;
    moisVus.add(e.mois);
    for (const l of e.lignes) {
      const s = sensEbe(l.compte);
      if (s === 0) continue;
      // Produits au crédit, charges au débit.
      const signeNaturel = s === 1 ? (l.sens === "credit" ? 1 : -1) : l.sens === "debit" ? -1 : 1;
      ebe += signeNaturel * l.montant;
    }
  }
  const nbMois = Math.max(1, moisVus.size);
  const solde = (c: string) => (c in gl.comptes ? soldeCompte(gl, c) : 0);
  return {
    detteFinanciere: solde("164"),
    ebeAnnuel: Math.round((ebe * 12) / nbMois),
    fondsPropres: solde("101") + resultat(gl),
    tresorerie: solde("512"),
  };
}

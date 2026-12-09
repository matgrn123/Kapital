import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";

// Chantier C : ce que les prêteurs lisent dans la comptabilité de l'entreprise, calculé à partir
// des lignes brutes du grand livre (table ledger_entries). Fonction pure, montants en centimes.

export type LigneGrandLivre = {
  readonly compte: string;
  readonly sens: "debit" | "credit";
  readonly montant_centimes: number;
  readonly mois_jeu: number;
};

export type SituationComptable = {
  /** Capital, réserves, report à nouveau (10x, 11x, 12x) + résultat cumulé (7 − 6). */
  readonly fondsPropres: Centimes;
  /** Ventes (70x) des 12 derniers mois de jeu, mois courant compris. */
  readonly chiffreAffaires12Mois: Centimes;
  /** Produits (7) moins charges (6) des 12 derniers mois. */
  readonly resultat12Mois: Centimes;
  /** Stocks de matières et de produits finis (31, 35). */
  readonly valeurStocks: Centimes;
  /** Matériel net d'amortissements (2154 − 2815). */
  readonly valeurMateriel: Centimes;
  /** Locaux possédés nets d'amortissements (213, 2135 − 2813, 28135). */
  readonly valeurLocauxPossedes: Centimes;
  /** Mois écoulés depuis la première écriture (0 sans écriture). */
  readonly ancienneteMois: number;
};

/** Solde débiteur (débit − crédit) d'une ligne. */
const debiteur = (l: LigneGrandLivre) => (l.sens === "debit" ? 1 : -1) * Number(l.montant_centimes);

export function situationComptable(lignes: readonly LigneGrandLivre[], moisCourant: number): SituationComptable {
  let capitaux = 0;
  let resultatCumule = 0;
  let ca12 = 0;
  let resultat12 = 0;
  let stocks = 0;
  let materiel = 0;
  let locaux = 0;
  let premierMois = Infinity;
  const debut12 = moisCourant - 11;
  for (const l of lignes) {
    const d = debiteur(l);
    const c = l.compte;
    if (Number.isFinite(l.mois_jeu)) premierMois = Math.min(premierMois, l.mois_jeu);
    const recent = l.mois_jeu >= debut12 && l.mois_jeu <= moisCourant;
    if (c.startsWith("10") || c.startsWith("11") || c.startsWith("12")) capitaux -= d;
    else if (c.startsWith("6") || c.startsWith("7")) {
      resultatCumule -= d;
      if (recent) {
        resultat12 -= d;
        if (c.startsWith("70")) ca12 -= d;
      }
    } else if (c === "31" || c === "35") stocks += d;
    else if (c === "2154" || c === "2815") materiel += d;
    else if (c === "213" || c === "2135" || c === "2813" || c === "28135") locaux += d;
  }
  return {
    fondsPropres: centimes(Math.round(capitaux + resultatCumule)),
    chiffreAffaires12Mois: centimes(Math.round(ca12)),
    resultat12Mois: centimes(Math.round(resultat12)),
    valeurStocks: centimes(Math.max(Math.round(stocks), 0)),
    valeurMateriel: centimes(Math.max(Math.round(materiel), 0)),
    valeurLocauxPossedes: centimes(Math.max(Math.round(locaux), 0)),
    ancienneteMois: Number.isFinite(premierMois) ? Math.max(moisCourant - premierMois, 0) : 0,
  };
}

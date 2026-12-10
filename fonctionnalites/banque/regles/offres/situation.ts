import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { EntreesNote } from "./note.js";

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
  // --- Note de risque (decisions/E-note-financements.md) : mois clos seulement, ramenés à un an.
  /** Capital social apporté (101). */
  readonly capitalSocial: Centimes;
  /** Mois de comptes clos depuis la première écriture (= ancienneteMois). */
  readonly moisClos: number;
  /** Ventes (70x) des 12 derniers mois clos au plus, ramenées à 12 mois. */
  readonly chiffreAffairesAnnuelClos: Centimes;
  /** EBE (produits 70 à 74 − charges 60 à 65) des mois clos, ramené à 12 mois. */
  readonly ebeAnnuelClos: Centimes;
  /** CAF (résultat + dotations − reprises, hors plus-values de cession) des mois clos, ramenée à 12 mois. */
  readonly cafAnnuelClos: Centimes;
  /** Charges courantes (60 à 66) d'un mois clos moyen. */
  readonly chargesMensuellesCloses: Centimes;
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
  let capitalSocial = 0;
  // Mois clos : les 12 derniers au plus, avant le mois courant.
  let caClos = 0;
  let ebeClos = 0;
  let cafClos = 0;
  let chargesClos = 0;
  const debutClos = moisCourant - 12;
  for (const l of lignes) {
    const d = debiteur(l);
    const c = l.compte;
    if (Number.isFinite(l.mois_jeu)) premierMois = Math.min(premierMois, l.mois_jeu);
    const recent = l.mois_jeu >= debut12 && l.mois_jeu <= moisCourant;
    if (c === "101") capitalSocial -= d;
    if (l.mois_jeu >= debutClos && l.mois_jeu < moisCourant && (c.startsWith("6") || c.startsWith("7"))) {
      const n2 = Number(c.slice(0, 2));
      if (c.startsWith("70")) caClos -= d;
      if (n2 >= 70 && n2 <= 74) ebeClos -= d;
      if (n2 >= 60 && n2 <= 65) ebeClos -= d;
      if (n2 >= 60 && n2 <= 66) chargesClos += d;
      // CAF = résultat + dotations (68) − reprises (78) − produits de cession (775) + valeur des biens cédés (675).
      if (!(n2 === 68 || n2 === 78 || c.startsWith("675") || c.startsWith("775"))) cafClos -= d;
    }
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
  const moisClos = Number.isFinite(premierMois) ? Math.max(moisCourant - premierMois, 0) : 0;
  const nClos = Math.min(moisClos, 12);
  const annuel = (x: number) => centimes(nClos > 0 ? Math.round((x * 12) / nClos) : 0);
  return {
    fondsPropres: centimes(Math.round(capitaux + resultatCumule)),
    chiffreAffaires12Mois: centimes(Math.round(ca12)),
    resultat12Mois: centimes(Math.round(resultat12)),
    valeurStocks: centimes(Math.max(Math.round(stocks), 0)),
    valeurMateriel: centimes(Math.max(Math.round(materiel), 0)),
    valeurLocauxPossedes: centimes(Math.max(Math.round(locaux), 0)),
    ancienneteMois: moisClos,
    capitalSocial: centimes(Math.max(Math.round(capitalSocial), 0)),
    moisClos,
    chiffreAffairesAnnuelClos: annuel(caClos),
    ebeAnnuelClos: annuel(ebeClos),
    cafAnnuelClos: annuel(cafClos),
    chargesMensuellesCloses: centimes(nClos > 0 ? Math.round(chargesClos / nClos) : 0),
  };
}

/** Les entrées de la note de risque, à partir de la comptabilité et de ce que le serveur sait par ailleurs. */
export function entreesNoteDepuis(
  compta: SituationComptable,
  autres: {
    readonly dette: Centimes;
    readonly tresorerie: Centimes;
    readonly moisDecouvertConsecutifs: number;
    readonly incidentsPaiement: number;
  },
): EntreesNote {
  return {
    dette: autres.dette,
    fondsPropres: compta.fondsPropres,
    capitalSocial: compta.capitalSocial,
    tresorerie: autres.tresorerie,
    chiffreAffaires12Mois: compta.chiffreAffairesAnnuelClos,
    ebe12Mois: compta.ebeAnnuelClos,
    caf12Mois: compta.cafAnnuelClos,
    chargesMensuelles: compta.chargesMensuellesCloses,
    moisClos: compta.moisClos,
    moisDecouvertConsecutifs: autres.moisDecouvertConsecutifs,
    incidentsPaiement: autres.incidentsPaiement,
  };
}

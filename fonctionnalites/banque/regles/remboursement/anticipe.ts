import type { EcritureComptable } from "../../../../noyau/regles/comptabilite/types.js";
import type { Pret } from "../../../../noyau/regles/types/entreprise.js";
import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import { centimes, moisJeu, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import {
  echeancesRestantes,
  pretActif,
  dureePourMensualite,
  lignesDepuisBase,
  mensualiteEnCours,
  sommeLignes,
  type BaseEcheancier,
  type LigneEcheancier,
  type ModificationEcheancier,
} from "./echeancier.js";
import type { ReglesRemboursement } from "./parametres.js";

// Chantier B : remboursement anticipé, total ou partiel. Fonction pure : elle chiffre
// l'opération (indemnité, économie d'intérêts, gain net, nouvel échéancier, écriture) ; le
// serveur l'enregistre telle quelle (fonction SQL appliquer_operation_pret, migration 0047).

/**
 * Après un remboursement partiel : « duree » garde la mensualité et finit plus tôt (le plus
 * d'intérêts économisés) ; « mensualite » garde la durée et baisse la mensualité.
 */
export type ModeAnticipe = "duree" | "mensualite";

export type DemandeAnticipe = {
  /** Capital à rembourser ; ignoré si `total`. */
  readonly montant?: number;
  readonly total?: boolean;
  readonly mode?: ModeAnticipe;
};

export type CodeRefusAnticipe =
  | "pret_inactif"
  | "montant_invalide"
  | "montant_trop_eleve"
  | "montant_trop_faible"
  | "tresorerie_insuffisante";

export type SimulationAnticipe =
  | {
      readonly ok: true;
      readonly total: boolean;
      readonly mode: ModeAnticipe;
      /** Capital remboursé. */
      readonly montant: Centimes;
      readonly indemnite: Centimes;
      /** Ce qui sort de la trésorerie : capital + indemnité. */
      readonly sortieTresorerie: Centimes;
      /** Intérêts qu'on ne paiera plus. */
      readonly economieInterets: Centimes;
      /** Économie − indemnité (négatif : l'opération coûte plus qu'elle ne rapporte). */
      readonly gainNet: Centimes;
      readonly mensualiteAvant: Centimes;
      readonly mensualiteApres: Centimes;
      readonly echeancesRestantesAvant: number;
      readonly echeancesRestantesApres: number;
      /** Mois de la dernière échéance, avant et après (null : plus rien à payer). */
      readonly finAvant: number | null;
      readonly finApres: number | null;
      readonly capitalRestantApres: Centimes;
      readonly pretApres: Pret;
      readonly ecriture: EcritureComptable;
      readonly echeancier: ModificationEcheancier;
    }
  | {
      readonly ok: false;
      readonly code: CodeRefusAnticipe;
      readonly message: string;
      /** Ce qu'il faudrait changer, en une phrase. */
      readonly conseil?: string;
    };

/** Indemnité : taux du contrat × capital remboursé, plafonnée à N mois d'intérêts sur ce capital. */
export function indemniteAnticipe(montant: number, tauxAnnuel: number, regles: ReglesRemboursement): Centimes {
  const r = regles.anticipe;
  const parTaux = Math.round(montant * r.indemniteTaux);
  const plafond = Math.round(montant * (tauxAnnuel / 12) * r.indemnitePlafondMoisInterets);
  return centimes(Math.max(0, Math.min(parTaux, plafond)));
}

/** Plus petit remboursement partiel accepté (le solde du prêt est toujours accepté). */
export function montantMinAnticipe(p: Pret, regles: ReglesRemboursement): Centimes {
  return centimes(Math.min(Math.ceil(p.capitalInitial * regles.anticipe.partMinCapitalInitial), p.capitalRestant));
}

const refus = (code: CodeRefusAnticipe, message: string, conseil?: string): SimulationAnticipe => ({
  ok: false,
  code,
  message,
  ...(conseil ? { conseil } : {}),
});

export function simulerRemboursementAnticipe(
  p: Pret,
  demande: DemandeAnticipe,
  contexte: { readonly mois: number; readonly tresorerie: number },
  regles: ReglesRemboursement,
): SimulationAnticipe {
  const restantes = echeancesRestantes(p, contexte.mois);
  if (!pretActif(p) || restantes.length === 0) {
    return refus("pret_inactif", "Ce prêt n'a plus rien à rembourser.");
  }
  const total = demande.total === true || demande.montant === p.capitalRestant;
  const montant = total ? p.capitalRestant : (demande.montant ?? 0);
  if (!Number.isInteger(montant) || montant <= 0) {
    return refus("montant_invalide", "Indique un montant en euros, supérieur à zéro.");
  }
  if (montant > p.capitalRestant) {
    return refus(
      "montant_trop_eleve",
      `Tu ne dois plus que ${eurosTexte(p.capitalRestant)} sur ce prêt.`,
      "Choisis « Tout solder » pour rembourser le prêt en entier.",
    );
  }
  const min = montantMinAnticipe(p, regles);
  if (!total && montant < min) {
    return refus(
      "montant_trop_faible",
      `Le contrat impose un remboursement partiel d'au moins ${eurosTexte(min)} (${Math.round(regles.anticipe.partMinCapitalInitial * 100)} % du capital emprunté).`,
      `Rembourse au moins ${eurosTexte(min)}, ou solde tout le prêt.`,
    );
  }
  const indemnite = indemniteAnticipe(montant, p.tauxAnnuel, regles);
  const sortie = montant + indemnite;
  if (contexte.tresorerie - sortie < 0) {
    return refus(
      "tresorerie_insuffisante",
      `Il faut ${eurosTexte(sortie)} (capital + indemnité) et ta trésorerie est de ${eurosTexte(contexte.tresorerie)} : on ne rembourse pas un prêt avec un découvert.`,
      `Rembourse au plus ${eurosTexte(Math.max(0, Math.floor(contexte.tresorerie / (1 + regles.anticipe.indemniteTaux))))}.`,
    );
  }

  // In fine : pas de mensualité de capital à garder, la durée reste et l'intérêt baisse.
  const mode: ModeAnticipe = p.mode === "in_fine" ? "mensualite" : (demande.mode ?? "duree");
  const prochaine = restantes[0]!;
  const capitalApres = p.capitalRestant - montant;
  const dureeRestante = restantes.length;
  const mensualiteAvant = mensualiteEnCours(p);
  const dureeApres =
    capitalApres <= 0
      ? 0
      : mode === "duree"
        ? dureePourMensualite(capitalApres, p.tauxAnnuel, mensualiteAvant, dureeRestante)
        : dureeRestante;
  const base: BaseEcheancier = {
    capital: centimes(capitalApres),
    moisDebut: moisJeu(prochaine.mois - 1),
    dureeMois: dureeApres,
    premierNumero: prochaine.numero,
  };
  const lignesApres: readonly LigneEcheancier[] = lignesDepuisBase(base, p.tauxAnnuel, p.mode);
  const economie = centimes(Math.max(0, sommeLignes(restantes, "interets") - sommeLignes(lignesApres, "interets")));
  const versionApres = (p.version ?? 0) + 1;

  const pretApres: Pret = {
    ...p,
    capitalRestant: centimes(capitalApres),
    echeancierEnCours: base,
    version: versionApres,
  };
  const ecriture: EcritureComptable = {
    id: `pret_anticipe_${p.id}_v${versionApres}`,
    mois: moisJeu(contexte.mois),
    libelle: total ? "Remboursement anticipé total du prêt" : "Remboursement anticipé partiel du prêt",
    lignes: [
      { compte: "164", sens: "debit", montant: centimes(montant) },
      ...(indemnite > 0 ? [{ compte: "668", sens: "debit" as const, montant: indemnite }] : []),
      { compte: "512", sens: "credit", montant: centimes(sortie) },
    ],
  };
  return {
    ok: true,
    total,
    mode,
    montant: centimes(montant),
    indemnite,
    sortieTresorerie: centimes(sortie),
    economieInterets: economie,
    gainNet: centimes(economie - indemnite),
    mensualiteAvant,
    mensualiteApres: lignesApres[0]?.montant ?? centimes(0),
    echeancesRestantesAvant: dureeRestante,
    echeancesRestantesApres: lignesApres.length,
    finAvant: restantes[restantes.length - 1]!.mois,
    finApres: lignesApres[lignesApres.length - 1]?.mois ?? null,
    capitalRestantApres: centimes(capitalApres),
    pretApres,
    ecriture,
    echeancier: {
      pretId: p.id,
      depuisNumero: prochaine.numero,
      numeroMarque: null,
      statutMarque: null,
      lignes: lignesApres,
    },
  };
}

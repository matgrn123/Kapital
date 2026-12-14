import type { Parametres } from "@kapital/content";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";

// Chantier B : les chiffres du remboursement anticipé, du report et des incidents de paiement,
// lus dans les paramètres sourcés (préfixes pret_anticipe_, pret_report_, pret_incident_).

export class ErreurRemboursement extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurRemboursement";
  }
}

export type ReglesRemboursement = {
  readonly anticipe: {
    /** Indemnité : part du capital remboursé par anticipation (ratio, ex. 0,03). */
    readonly indemniteTaux: number;
    /** Plafond de l'indemnité, en mois d'intérêts sur le capital remboursé. */
    readonly indemnitePlafondMoisInterets: number;
    /** Remboursement partiel minimal, en part du capital emprunté (le solde est toujours permis). */
    readonly partMinCapitalInitial: number;
  };
  readonly report: {
    readonly frais: Centimes;
    readonly maxParPret: number;
    readonly echeancesPasseesMin: number;
    /** Impayés en cours tolérés au plus. */
    readonly incidentsMax: number;
    /** Score minimal de la note de risque (0 à 100), quand la note est fournie. */
    readonly scoreNoteMin: number;
  };
  readonly incident: {
    /** Découvert jusqu'auquel la banque paie encore les échéances (montant positif). */
    readonly decouvertAutorise: Centimes;
    /** Pénalité de retard : part de l'échéance impayée. */
    readonly penaliteTaux: number;
    /** Impayés en cours qui déclenchent la déchéance du terme. */
    readonly nombreAvantDecheance: number;
    /** Échéances payées à l'heure d'affilée qui effacent un impayé. */
    readonly echeancesPourEffacer: number;
    /** Indemnité d'exigibilité anticipée : part du capital restant dû. */
    readonly indemniteDecheanceTaux: number;
  };
};

function lire(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new ErreurRemboursement(`Paramètre manquant : ${cle}.`);
  if (!Number.isFinite(p.valeur)) throw new ErreurRemboursement(`Paramètre ${cle} : valeur invalide.`);
  return p.valeur;
}

function positifOuNul(params: Parametres, cle: string): number {
  const v = lire(params, cle);
  if (v < 0) throw new ErreurRemboursement(`${cle} ne peut pas être négatif, reçu ${v}.`);
  return v;
}

function entier(params: Parametres, cle: string, min: number): number {
  const v = lire(params, cle);
  if (!Number.isInteger(v) || v < min) {
    throw new ErreurRemboursement(`${cle} doit être un entier ≥ ${min}, reçu ${v}.`);
  }
  return v;
}

function ratio(params: Parametres, cle: string): number {
  const v = positifOuNul(params, cle);
  if (v > 1) throw new ErreurRemboursement(`${cle} est un ratio entre 0 et 1, reçu ${v}.`);
  return v;
}

export function reglesRemboursementDepuis(params: Parametres): ReglesRemboursement {
  return {
    anticipe: {
      indemniteTaux: ratio(params, "pret_anticipe_indemnite_taux"),
      indemnitePlafondMoisInterets: positifOuNul(params, "pret_anticipe_indemnite_plafond_mois_interets"),
      partMinCapitalInitial: ratio(params, "pret_anticipe_part_min_capital_initial"),
    },
    report: {
      frais: centimes(entier(params, "pret_report_frais_centimes", 0)),
      maxParPret: entier(params, "pret_report_max_par_pret", 0),
      echeancesPasseesMin: entier(params, "pret_report_echeances_passees_min", 0),
      incidentsMax: entier(params, "pret_report_incidents_max", 0),
      scoreNoteMin: positifOuNul(params, "pret_report_score_note_min"),
    },
    incident: {
      decouvertAutorise: centimes(entier(params, "pret_incident_decouvert_autorise_centimes", 0)),
      penaliteTaux: ratio(params, "pret_incident_penalite_taux"),
      nombreAvantDecheance: entier(params, "pret_incident_nombre_avant_decheance", 1),
      echeancesPourEffacer: entier(params, "pret_incident_echeances_pour_effacer", 1),
      indemniteDecheanceTaux: ratio(params, "pret_incident_indemnite_decheance_taux"),
    },
  };
}

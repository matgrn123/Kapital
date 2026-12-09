import type { Parametres, TypePreteur } from "@kapital/content";
import type { LettreNote } from "../types.js";
import { ErreurPrets } from "../capacite.js";

// Chantier C : tous les chiffres des offres, lus dans les paramètres sourcés (note_*, offre_*,
// preteur_*). Le catalogue des prêteurs vient de packages/content/preteurs-v1.json.

export type Preteur = TypePreteur;

export type ReglesNote = {
  readonly scoreBase: number;
  readonly pointsEndettementMax: number;
  readonly endettementRatioSain: number;
  readonly endettementRatioDanger: number;
  readonly pointsRentabiliteMax: number;
  readonly rentabiliteMargePleine: number;
  readonly pointsSansChiffreAffaires: number;
  readonly pointsAncienneteMax: number;
  readonly ancienneteMoisPleine: number;
  readonly pointsParMoisDecouvert: number;
  readonly pointsDecouvertMax: number;
  readonly pointsParIncident: number;
  readonly pointsIncidentsMax: number;
  /** Score minimal de A, B, C, D (en dessous de D : E). */
  readonly seuils: Readonly<Record<"A" | "B" | "C" | "D", number>>;
  /** Prime de risque ajoutée au taux selon la lettre (ratio annuel). */
  readonly primes: Readonly<Record<LettreNote, number>>;
};

export type ReglesRelation = {
  readonly bonusParEcheance: number;
  readonly bonusMax: number;
  readonly malusParIncident: number;
  readonly malusMax: number;
  readonly echeancesFidele: number;
  readonly bonusNegociationFidele: number;
};

export type ReglesNegociation = {
  readonly effetParLettre: number;
  readonly facteurSuretes: number;
  readonly probaMin: number;
  readonly probaMax: number;
};

export type ReglesOffres = {
  readonly note: ReglesNote;
  readonly relation: ReglesRelation;
  readonly negociation: ReglesNegociation;
  readonly majorationInFine: number;
  readonly validiteHeures: number;
  /** Les frais de dossier ne dépassent jamais cette part du montant. */
  readonly fraisPartMax: number;
};

function lire(params: Parametres, cle: string, min = 0): number {
  const p = params[cle];
  if (!p) throw new ErreurPrets(`Paramètre manquant : ${cle}.`);
  if (!Number.isFinite(p.valeur) || p.valeur < min) {
    throw new ErreurPrets(`Paramètre ${cle} : valeur invalide (${p.valeur}).`);
  }
  return p.valeur;
}

export function reglesOffresDepuis(params: Parametres): ReglesOffres {
  const seuils = {
    A: lire(params, "note_seuil_a"),
    B: lire(params, "note_seuil_b"),
    C: lire(params, "note_seuil_c"),
    D: lire(params, "note_seuil_d"),
  };
  if (!(seuils.A > seuils.B && seuils.B > seuils.C && seuils.C > seuils.D)) {
    throw new ErreurPrets("Les seuils de note doivent décroître de A à D.");
  }
  const ratioSain = lire(params, "note_endettement_ratio_sain");
  const ratioDanger = lire(params, "note_endettement_ratio_danger");
  if (ratioDanger <= ratioSain) throw new ErreurPrets("note_endettement_ratio_danger doit dépasser le ratio sain.");
  const probaMin = lire(params, "offre_negociation_proba_min");
  const probaMax = lire(params, "offre_negociation_proba_max");
  if (probaMax > 1 || probaMin > probaMax) throw new ErreurPrets("Bornes de probabilité de négociation incohérentes.");
  return {
    note: {
      scoreBase: lire(params, "note_score_base"),
      pointsEndettementMax: lire(params, "note_points_endettement_max"),
      endettementRatioSain: ratioSain,
      endettementRatioDanger: ratioDanger,
      pointsRentabiliteMax: lire(params, "note_points_rentabilite_max"),
      rentabiliteMargePleine: lire(params, "note_rentabilite_marge_pleine", Number.MIN_VALUE),
      pointsSansChiffreAffaires: lire(params, "note_points_sans_chiffre_affaires"),
      pointsAncienneteMax: lire(params, "note_points_anciennete_max"),
      ancienneteMoisPleine: lire(params, "note_anciennete_mois_pleine", 1),
      pointsParMoisDecouvert: lire(params, "note_points_par_mois_decouvert"),
      pointsDecouvertMax: lire(params, "note_points_decouvert_max"),
      pointsParIncident: lire(params, "note_points_par_incident"),
      pointsIncidentsMax: lire(params, "note_points_incidents_max"),
      seuils,
      primes: {
        A: lire(params, "note_prime_a"),
        B: lire(params, "note_prime_b"),
        C: lire(params, "note_prime_c"),
        D: lire(params, "note_prime_d"),
        E: lire(params, "note_prime_e"),
      },
    },
    relation: {
      bonusParEcheance: lire(params, "preteur_relation_bonus_par_echeance"),
      bonusMax: lire(params, "preteur_relation_bonus_max"),
      malusParIncident: lire(params, "preteur_relation_malus_par_incident"),
      malusMax: lire(params, "preteur_relation_malus_max"),
      echeancesFidele: lire(params, "preteur_relation_echeances_fidele", 1),
      bonusNegociationFidele: lire(params, "preteur_relation_bonus_negociation_fidele"),
    },
    negociation: {
      effetParLettre: lire(params, "offre_negociation_effet_par_lettre"),
      facteurSuretes: lire(params, "offre_negociation_facteur_suretes"),
      probaMin,
      probaMax,
    },
    majorationInFine: lire(params, "offre_majoration_in_fine"),
    validiteHeures: lire(params, "offre_validite_heures", 1),
    fraisPartMax: lire(params, "offre_frais_part_max"),
  };
}

/** Rang d'une lettre : A = 0 … E = 4. */
export const RANG_LETTRE: Readonly<Record<LettreNote, number>> = { A: 0, B: 1, C: 2, D: 3, E: 4 };

/** La note `a` est-elle au moins aussi bonne que `b` ? */
export function noteAuMoins(a: LettreNote, b: LettreNote): boolean {
  return RANG_LETTRE[a] <= RANG_LETTRE[b];
}

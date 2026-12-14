import type { Parametres, TypePreteur } from "@kapital/content";
import type { ObjetPret } from "../../../../noyau/regles/types/entreprise.js";
import { reglesRisqueDepuis, type ReglesRisque } from "../risque.js";
import type { LettreNote } from "../types.js";
import { ErreurPrets, reglesPretDepuis, type ReglesPret } from "../capacite.js";

// Chantier C : tous les chiffres des offres, lus dans les paramètres sourcés (note_*, offre_*,
// preteur_*). Le catalogue des prêteurs vient de packages/content/preteurs-v1.json.

export type Preteur = TypePreteur;

export type ReglesNote = {
  readonly scoreBase: number;
  readonly pointsRentabiliteMax: number;
  /** EBE / chiffre d'affaires qui donne tous les points de rentabilité. */
  readonly rentabiliteMargePleine: number;
  readonly pointsSansChiffreAffaires: number;
  readonly pointsCapaciteMax: number;
  /** Dette / CAF (en années) : tous les points en dessous de « saine », neutre à « neutre », tous retirés à « danger ». */
  readonly capaciteAnneesSaine: number;
  readonly capaciteAnneesNeutre: number;
  readonly capaciteAnneesDanger: number;
  readonly pointsEndettementMax: number;
  readonly endettementRatioSain: number;
  readonly endettementRatioDanger: number;
  readonly pointsLiquiditeMax: number;
  /** Trésorerie en mois de charges : neutre à « neutre », tous les points à « pleine ». */
  readonly liquiditeMoisNeutre: number;
  readonly liquiditeMoisPleine: number;
  readonly pointsParMoisDecouvert: number;
  readonly pointsDecouvertMax: number;
  readonly pointsParIncident: number;
  readonly pointsIncidentsMax: number;
  /** Score minimal de A, B, C, D (en dessous de D : E). */
  readonly seuils: Readonly<Record<"A" | "B" | "C" | "D", number>>;
  /** Verrous : meilleure lettre possible (rang 0 = A … 4 = E) quand un signal grave est présent. */
  readonly verrous: {
    readonly moisProvisoire: number;
    readonly rangProvisoire: number;
    readonly moisJeune: number;
    readonly rangJeune: number;
    readonly rangDemiCapital: number;
    readonly rangFondsPropresNegatifs: number;
    readonly rangCafNegative: number;
    readonly rangIncident: number;
    readonly incidentsMultiples: number;
    readonly rangIncidentsMultiples: number;
  };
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
  /** Règles par objet des offres (marges, durées, plafonds) : voir reglesPretPourOffres. */
  readonly pret: ReglesPret;
  readonly note: ReglesNote;
  /** Défaillance par lettre, perte en cas de défaut, récupération des sûretés : la prime de risque. */
  readonly risque: ReglesRisque;
  /** Objets pour lesquels l'in fine se pratique (crédit de stock, immobilier). */
  readonly inFineParObjet: Readonly<Record<ObjetPret, boolean>>;
  /** Part de la valeur du stock qu'un prêteur adossé au stock accepte de prêter (1 − décote de vente forcée). */
  readonly ratioAdossementStocks: number;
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
  const anneesSaine = lire(params, "note_capacite_annees_saine", Number.MIN_VALUE);
  const anneesNeutre = lire(params, "note_capacite_annees_neutre", Number.MIN_VALUE);
  const anneesDanger = lire(params, "note_capacite_annees_danger", Number.MIN_VALUE);
  if (!(anneesSaine < anneesNeutre && anneesNeutre < anneesDanger)) {
    throw new ErreurPrets("Seuils de capacité de remboursement : saine < neutre < danger attendu.");
  }
  const moisNeutre = lire(params, "note_liquidite_mois_neutre", Number.MIN_VALUE);
  const moisPleine = lire(params, "note_liquidite_mois_pleine", Number.MIN_VALUE);
  if (moisPleine <= moisNeutre) throw new ErreurPrets("note_liquidite_mois_pleine doit dépasser note_liquidite_mois_neutre.");
  const rang = (cle: string) => {
    const v = lire(params, cle);
    if (!Number.isInteger(v) || v > 4) throw new ErreurPrets(`${cle} : rang de lettre entre 0 (A) et 4 (E) attendu, reçu ${v}.`);
    return v;
  };
  const probaMin = lire(params, "offre_negociation_proba_min");
  const probaMax = lire(params, "offre_negociation_proba_max");
  if (probaMax > 1 || probaMin > probaMax) throw new ErreurPrets("Bornes de probabilité de négociation incohérentes.");
  return {
    note: {
      scoreBase: lire(params, "note_score_base"),
      pointsRentabiliteMax: lire(params, "note_points_rentabilite_max"),
      rentabiliteMargePleine: lire(params, "note_rentabilite_marge_pleine", Number.MIN_VALUE),
      pointsSansChiffreAffaires: lire(params, "note_points_sans_chiffre_affaires"),
      pointsCapaciteMax: lire(params, "note_points_capacite_max"),
      capaciteAnneesSaine: anneesSaine,
      capaciteAnneesNeutre: anneesNeutre,
      capaciteAnneesDanger: anneesDanger,
      pointsEndettementMax: lire(params, "note_points_endettement_max"),
      endettementRatioSain: ratioSain,
      endettementRatioDanger: ratioDanger,
      pointsLiquiditeMax: lire(params, "note_points_liquidite_max"),
      liquiditeMoisNeutre: moisNeutre,
      liquiditeMoisPleine: moisPleine,
      pointsParMoisDecouvert: lire(params, "note_points_par_mois_decouvert"),
      pointsDecouvertMax: lire(params, "note_points_decouvert_max"),
      pointsParIncident: lire(params, "note_points_par_incident"),
      pointsIncidentsMax: lire(params, "note_points_incidents_max"),
      seuils,
      verrous: {
        moisProvisoire: lire(params, "note_verrou_mois_provisoire", 1),
        rangProvisoire: rang("note_verrou_lettre_provisoire"),
        moisJeune: lire(params, "note_verrou_mois_jeune", 1),
        rangJeune: rang("note_verrou_lettre_jeune"),
        rangDemiCapital: rang("note_verrou_lettre_demi_capital"),
        rangFondsPropresNegatifs: rang("note_verrou_lettre_fonds_propres_negatifs"),
        rangCafNegative: rang("note_verrou_lettre_caf_negative"),
        rangIncident: rang("note_verrou_lettre_incident"),
        incidentsMultiples: lire(params, "note_verrou_incidents_multiples", 1),
        rangIncidentsMultiples: rang("note_verrou_lettre_incidents_multiples"),
      },
    },
    risque: reglesRisqueDepuis(params),
    pret: reglesPretPourOffres(params),
    inFineParObjet: {
      tresorerie: lire(params, "pret_in_fine_autorise_tresorerie") === 1,
      equipement: lire(params, "pret_in_fine_autorise_equipement") === 1,
      immobilier: lire(params, "pret_in_fine_autorise_immobilier") === 1,
    },
    ratioAdossementStocks: 1 - lire(params, "surete_decote_vente_forcee_stocks"),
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

/**
 * Règles par objet des offres des prêteurs (decisions/E-note-financements.md) : celles d'AE-4, avec
 * les marges recalées sur les taux réels (offre_marge_estr_*) et le crédit de stock de 3 à 12 mois
 * (offre_duree_*_tresorerie). L'ancien prêt AE-4 (achat de local) garde ses propres valeurs.
 */
export function reglesPretPourOffres(params: Parametres): ReglesPret {
  const base = reglesPretDepuis(params);
  const marge = (o: ObjetPret) => lire(params, `offre_marge_estr_${o}`, Number.MIN_VALUE);
  const min = lire(params, "offre_duree_min_mois_tresorerie", 1);
  const max = lire(params, "offre_duree_max_mois_tresorerie", 1);
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new ErreurPrets("Durées du crédit de stock : entiers, maximum ≥ minimum.");
  }
  return {
    ...base,
    parObjet: {
      tresorerie: { ...base.parObjet.tresorerie, margeSurEstr: marge("tresorerie"), dureeMinMois: min, dureeMaxMois: max },
      equipement: { ...base.parObjet.equipement, margeSurEstr: marge("equipement") },
      immobilier: { ...base.parObjet.immobilier, margeSurEstr: marge("immobilier") },
    },
  };
}

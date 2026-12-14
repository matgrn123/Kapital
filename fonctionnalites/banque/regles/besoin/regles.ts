import type { Parametres } from "@kapital/content";

// Chantier D : chiffres du besoin de financement, lus dans les paramètres (préfixe besoin_).

export class ErreurBesoin extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurBesoin";
  }
}

/** Nature d'un projet que le joueur veut financer ; elle décide de l'outil conseillé. */
export type NatureProjet = "materiel" | "boutique" | "local" | "stock";

export type ReglesBesoin = {
  /** Coussin de sécurité, en mois de décaissements courants. */
  readonly coussinMoisDecaissements: number;
  readonly coussinMinimum: number;
  readonly horizonPlanMois: number;
  readonly horizonAlerteMois: number;
  /** Mois clos pris pour mesurer le rythme des flux. */
  readonly moisHistorique: number;
  readonly arrondi: number;
  readonly dureeConseillee: Readonly<Record<NatureProjet | "tresorerie", number>>;
  /** BFR au-delà duquel il est « à surveiller », en mois de chiffre d'affaires. */
  readonly bfrMoisVentesSurveiller: number;
};

function lire(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new ErreurBesoin(`Paramètre manquant : ${cle}.`);
  if (!Number.isFinite(p.valeur)) throw new ErreurBesoin(`Paramètre ${cle} : valeur invalide.`);
  return p.valeur;
}

function positifOuNul(params: Parametres, cle: string): number {
  const v = lire(params, cle);
  if (v < 0) throw new ErreurBesoin(`${cle} ne peut pas être négatif, reçu ${v}.`);
  return v;
}

function entierPositif(params: Parametres, cle: string): number {
  const v = lire(params, cle);
  if (!Number.isInteger(v) || v <= 0) throw new ErreurBesoin(`${cle} doit être un entier > 0, reçu ${v}.`);
  return v;
}

export function reglesBesoinDepuis(params: Parametres): ReglesBesoin {
  const horizonPlanMois = entierPositif(params, "besoin_horizon_plan_mois");
  const horizonAlerteMois = entierPositif(params, "besoin_horizon_alerte_mois");
  if (horizonAlerteMois > horizonPlanMois) {
    throw new ErreurBesoin("besoin_horizon_alerte_mois ne peut pas dépasser besoin_horizon_plan_mois.");
  }
  return {
    coussinMoisDecaissements: positifOuNul(params, "besoin_coussin_mois_decaissements"),
    coussinMinimum: positifOuNul(params, "besoin_coussin_minimum_centimes"),
    horizonPlanMois,
    horizonAlerteMois,
    moisHistorique: entierPositif(params, "besoin_mois_historique"),
    arrondi: entierPositif(params, "besoin_arrondi_centimes"),
    dureeConseillee: {
      materiel: entierPositif(params, "besoin_duree_conseillee_mois_materiel"),
      boutique: entierPositif(params, "besoin_duree_conseillee_mois_boutique"),
      local: entierPositif(params, "besoin_duree_conseillee_mois_local"),
      stock: entierPositif(params, "besoin_duree_conseillee_mois_tresorerie"),
      tresorerie: entierPositif(params, "besoin_duree_conseillee_mois_tresorerie"),
    },
    bfrMoisVentesSurveiller: positifOuNul(params, "besoin_bfr_mois_ventes_surveiller"),
  };
}

import type { Parametres } from "@kapital/content";
import type { ProfilPreteur, TypeSurete } from "../types.js";

// Chantier D : chiffres des sûretés et des covenants, lus dans les paramètres sourcés
// (préfixes surete_ et covenant_). Aucun chiffre métier ailleurs.

export class ErreurSuretes extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurSuretes";
  }
}

export type ReglesSuretes = {
  /** Baisse de taux si le joueur accepte la sûreté (pleine quand elle couvre tout le prêt). */
  readonly baisseTaux: Readonly<Record<TypeSurete, number>>;
  readonly cautionQuotite: number;
  /** Revenus et patrimoine présumés du dirigeant : plafond de la caution (C. civ. art. 2300). */
  readonly cautionCapaciteDirigeant: number;
  readonly gageStocksRatioCouverture: number;
  readonly nantissementRatioCouverture: number;
  /** En dessous, une banque ne demande pas de sûreté réelle à une entreprise notée A ou B. */
  readonly seuilMontantSuretesReelles: number;
  readonly hypothequeFraisRatio: number;
  readonly nantissementFrais: number;
  readonly garantiePubliqueQuotite: number;
  readonly garantiePubliqueCommissionAnnuelle: number;
  readonly decoteStocks: number;
  readonly decoteMateriel: number;
  readonly decoteLocal: number;
  readonly loyerApresCessionLocalRatioMensuel: number;
  readonly loyerApresCessionMaterielRatioMensuel: number;
};

export type SeuilsCovenantsProfil = {
  readonly detteSurEbeMax: number;
  readonly detteSurFondsPropresMax: number;
};

export type ReglesCovenants = {
  readonly seuilMontant: number;
  readonly parProfil: Readonly<Record<ProfilPreteur, SeuilsCovenantsProfil>>;
  readonly tresorerieMinRatioMontant: number;
  readonly dureeMinMoisDetteSurEbe: number;
  /** Part du seuil en dessous de laquelle le covenant est « à surveiller ». */
  readonly margeAlerte: number;
  /** Mois de manquement consécutifs avant que le prêteur puisse exiger le remboursement. */
  readonly manquementsAvantExigibilite: number;
  /** Mois sur lesquels l'EBE est mesuré. */
  readonly moisEbe: number;
};

function lire(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new ErreurSuretes(`Paramètre manquant : ${cle}.`);
  if (!Number.isFinite(p.valeur)) throw new ErreurSuretes(`Paramètre ${cle} : valeur invalide.`);
  return p.valeur;
}

function positifOuNul(params: Parametres, cle: string): number {
  const v = lire(params, cle);
  if (v < 0) throw new ErreurSuretes(`${cle} ne peut pas être négatif, reçu ${v}.`);
  return v;
}

function ratio(params: Parametres, cle: string): number {
  const v = lire(params, cle);
  if (!(v >= 0 && v <= 1)) throw new ErreurSuretes(`${cle} doit être entre 0 et 1, reçu ${v}.`);
  return v;
}

function entierPositif(params: Parametres, cle: string): number {
  const v = lire(params, cle);
  if (!Number.isInteger(v) || v <= 0) throw new ErreurSuretes(`${cle} doit être un entier > 0, reçu ${v}.`);
  return v;
}

export function reglesSuretesDepuis(params: Parametres): ReglesSuretes {
  return {
    baisseTaux: {
      caution_dirigeant: positifOuNul(params, "surete_baisse_taux_caution_dirigeant"),
      nantissement_fonds: positifOuNul(params, "surete_baisse_taux_nantissement_fonds"),
      nantissement_materiel: positifOuNul(params, "surete_baisse_taux_nantissement_materiel"),
      gage_stocks: positifOuNul(params, "surete_baisse_taux_gage_stocks"),
      hypotheque: positifOuNul(params, "surete_baisse_taux_hypotheque"),
      garantie_publique: positifOuNul(params, "surete_baisse_taux_garantie_publique"),
    },
    cautionQuotite: ratio(params, "surete_caution_quotite"),
    cautionCapaciteDirigeant: entierPositif(params, "surete_caution_capacite_dirigeant_centimes"),
    gageStocksRatioCouverture: ratio(params, "surete_gage_stocks_ratio_couverture"),
    nantissementRatioCouverture: ratio(params, "surete_nantissement_ratio_couverture"),
    seuilMontantSuretesReelles: entierPositif(params, "surete_seuil_montant_suretes_reelles_centimes"),
    hypothequeFraisRatio: ratio(params, "surete_hypotheque_frais_ratio"),
    nantissementFrais: positifOuNul(params, "surete_nantissement_frais_centimes"),
    garantiePubliqueQuotite: ratio(params, "surete_garantie_publique_quotite"),
    garantiePubliqueCommissionAnnuelle: ratio(params, "surete_garantie_publique_commission_annuelle"),
    decoteStocks: ratio(params, "surete_decote_vente_forcee_stocks"),
    decoteMateriel: ratio(params, "surete_decote_vente_forcee_materiel"),
    decoteLocal: ratio(params, "surete_decote_vente_forcee_local"),
    loyerApresCessionLocalRatioMensuel: ratio(params, "surete_loyer_apres_cession_local_ratio_mensuel"),
    loyerApresCessionMaterielRatioMensuel: ratio(params, "surete_loyer_apres_cession_materiel_ratio_mensuel"),
  };
}

export function reglesCovenantsDepuis(params: Parametres): ReglesCovenants {
  return {
    seuilMontant: entierPositif(params, "covenant_seuil_montant_centimes"),
    parProfil: {
      banque: {
        detteSurEbeMax: positifOuNul(params, "covenant_banque_dette_sur_ebe_max"),
        detteSurFondsPropresMax: positifOuNul(params, "covenant_banque_dette_sur_fonds_propres_max"),
      },
      fonds: {
        detteSurEbeMax: positifOuNul(params, "covenant_fonds_dette_sur_ebe_max"),
        detteSurFondsPropresMax: positifOuNul(params, "covenant_fonds_dette_sur_fonds_propres_max"),
      },
    },
    tresorerieMinRatioMontant: ratio(params, "covenant_tresorerie_min_ratio_montant"),
    dureeMinMoisDetteSurEbe: entierPositif(params, "covenant_duree_min_mois_dette_sur_ebe"),
    margeAlerte: ratio(params, "covenant_marge_alerte"),
    manquementsAvantExigibilite: entierPositif(params, "covenant_manquements_avant_exigibilite"),
    moisEbe: entierPositif(params, "covenant_mois_ebe"),
  };
}

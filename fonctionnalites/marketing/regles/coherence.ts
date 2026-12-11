import type { Parametres } from "@kapital/content";
import { creerRng, graineDepuis } from "../../../noyau/regles/moteur/rng.js";
import type { MessageCampagne } from "../../../noyau/regles/types/decision.js";
import { centimes, type Centimes } from "../../../noyau/regles/types/primitifs.js";

// Ticket « Cohérence entre le message et le produit » (carte vierge, validé le 8 déc. 2026) :
// chaque campagne porte un message choisi en un clic (écolo, luxe, prix bas, tendance). Le moteur
// le compare à la réalité de ce que la marque vend : un message tenu donne un effet normal ou un
// bonus, un message démenti par les produits n'a presque pas d'effet et peut finir en scandale,
// révélé 1 à 3 mois plus tard. Le greenwashing est une pratique commerciale trompeuse : amende.
// Fonctions pures, tirages par graine, chiffres dans les paramètres (coherence_*).

export const MESSAGES_CAMPAGNE: readonly MessageCampagne[] = ["tendance", "prix_bas", "luxe", "ecolo"];

export const NOMS_MESSAGES: Readonly<Record<MessageCampagne, string>> = {
  tendance: "Tendance",
  prix_bas: "Petits prix",
  luxe: "Luxe",
  ecolo: "Écolo et responsable",
};

export function estMessageCampagne(x: unknown): x is MessageCampagne {
  return typeof x === "string" && (MESSAGES_CAMPAGNE as readonly string[]).includes(x);
}

export type ReglesCoherence = {
  /** Écolo : score ESG à partir duquel le message est tenu (cohérence 1) et sous lequel il est démenti (0). */
  readonly esgTenu: number;
  readonly esgDementi: number;
  /** Luxe : qualité moyenne des produits pour une cohérence de 1 et de 0. */
  readonly qualiteTenue: number;
  readonly qualiteDementie: number;
  /** Prix bas : prix / prix de référence de la gamme pour une cohérence de 1 et de 0. */
  readonly prixRelatifTenu: number;
  readonly prixRelatifDementi: number;
  /** Au-dessus de ce niveau de cohérence, l'effet est bonifié, jusqu'à (1 + bonusMax) à 1. */
  readonly seuilBonus: number;
  readonly bonusMax: number;
  /** Sous ce niveau de cohérence, risque de scandale, jusqu'à probaScandaleMax à 0. */
  readonly seuilScandale: number;
  readonly probaScandaleMax: number;
  readonly delaiScandaleMinMois: number;
  readonly delaiScandaleMaxMois: number;
  readonly malusDesirabiliteScandale: number;
  /** Amende pour allégation environnementale trompeuse, en part du coût de la campagne. */
  readonly tauxAmendeGreenwashing: number;
  /** Pendant la période d'apprentissage (étapes jusqu'à celle-ci comprise), l'avertissement est toujours montré. */
  readonly etapeApprentissage: number;
  readonly coutEtudeMarche: number;
  /** Une étude de marché montre l'avertissement (et les jauges exactes) pendant N mois. */
  readonly dureeEtudeMois: number;
};

export function reglesCoherenceDepuisParametres(params: Parametres): ReglesCoherence {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  return {
    esgTenu: lire("coherence_ecolo_esg_tenu"),
    esgDementi: lire("coherence_ecolo_esg_dementi"),
    qualiteTenue: lire("coherence_luxe_qualite_tenue"),
    qualiteDementie: lire("coherence_luxe_qualite_dementie"),
    prixRelatifTenu: lire("coherence_prix_bas_prix_relatif_tenu"),
    prixRelatifDementi: lire("coherence_prix_bas_prix_relatif_dementi"),
    seuilBonus: lire("coherence_seuil_bonus"),
    bonusMax: lire("coherence_bonus_max"),
    seuilScandale: lire("coherence_seuil_scandale"),
    probaScandaleMax: lire("coherence_proba_scandale_max"),
    delaiScandaleMinMois: lire("coherence_delai_scandale_min_mois"),
    delaiScandaleMaxMois: lire("coherence_delai_scandale_max_mois"),
    malusDesirabiliteScandale: lire("coherence_malus_desirabilite_scandale"),
    tauxAmendeGreenwashing: lire("coherence_taux_amende_greenwashing"),
    etapeApprentissage: lire("coherence_etape_apprentissage"),
    coutEtudeMarche: lire("etude_marche_cout"),
    dureeEtudeMois: lire("etude_marche_duree_mois"),
  };
}

/** Ce que la marque vend vraiment, vu par le public. */
export type RealiteProduits = {
  /** Qualité moyenne du catalogue (0 à 100), null sans produit. */
  readonly qualiteMoyenne: number | null;
  /** Prix moyen / prix de référence de la gamme, null sans prix. */
  readonly prixRelatif: number | null;
  /** Score ESG (0 à 100), null tant que rien n'a été acheté. */
  readonly esg: number | null;
};

/** Ramène x sur [0, 1] entre « démenti » (0) et « tenu » (1), dans un sens ou dans l'autre. */
function entre(x: number, dementi: number, tenu: number): number {
  if (tenu === dementi) return x >= tenu ? 1 : 0;
  return Math.max(0, Math.min(1, (x - dementi) / (tenu - dementi)));
}

/**
 * Accord entre le message et les produits, de 0 (démenti) à 1 (tenu).
 * - Tendance : aucune exigence (c'est un style, pas une promesse).
 * - Prix bas : seulement le prix, aucune exigence de normes (amélioration retenue).
 * - Luxe : la qualité ET le prix doivent suivre (le plus faible des deux compte).
 * - Écolo : le score ESG. Sans achat connu, la promesse ne repose sur rien : 0.
 */
export function coherence(message: MessageCampagne, realite: RealiteProduits, r: ReglesCoherence): number {
  switch (message) {
    case "tendance":
      return 1;
    case "prix_bas":
      return realite.prixRelatif === null ? 0.5 : entre(realite.prixRelatif, r.prixRelatifDementi, r.prixRelatifTenu);
    case "luxe": {
      const q = realite.qualiteMoyenne === null ? 0 : entre(realite.qualiteMoyenne, r.qualiteDementie, r.qualiteTenue);
      // Un produit de luxe vendu au prix d'entrée de gamme n'est pas crédible non plus.
      const p = realite.prixRelatif === null ? 0.5 : entre(realite.prixRelatif, r.prixRelatifTenu, 1 / r.prixRelatifTenu);
      return Math.min(q, p);
    }
    case "ecolo":
      return realite.esg === null ? 0 : entre(realite.esg, r.esgDementi, r.esgTenu);
  }
}

/** Multiplicateur de l'effet d'une action : 0 (démenti) à 1 au seuil, jusqu'à 1 + bonus si tenu. */
export function multiplicateurCoherence(c: number, r: ReglesCoherence): number {
  const x = Math.max(0, Math.min(1, c));
  if (x >= r.seuilBonus) return 1 + (r.bonusMax * (x - r.seuilBonus)) / Math.max(1e-9, 1 - r.seuilBonus);
  return x / r.seuilBonus;
}

/** Probabilité qu'une campagne finisse en scandale. */
export function probaScandale(c: number, r: ReglesCoherence): number {
  if (c >= r.seuilScandale) return 0;
  return (r.probaScandaleMax * (r.seuilScandale - Math.max(0, c))) / r.seuilScandale;
}

/**
 * Tirage du scandale d'une campagne (graine : société, mois, rang de l'action) : null si rien,
 * sinon le mois de jeu où il éclate (1 à 3 mois plus tard).
 */
export function tirerScandale(
  c: number,
  tirage: { readonly societe: string; readonly mois: number; readonly rang: number },
  r: ReglesCoherence,
): number | null {
  const rng = creerRng(graineDepuis("scandale", tirage.societe, tirage.mois, tirage.rang));
  const u = rng();
  const v = rng();
  if (u >= probaScandale(c, r)) return null;
  const etendue = r.delaiScandaleMaxMois - r.delaiScandaleMinMois + 1;
  return tirage.mois + r.delaiScandaleMinMois + Math.min(etendue - 1, Math.floor(v * etendue));
}

/** Campagne dont le scandale éclate à la clôture du mois. */
export type ScandaleRevele = {
  readonly id: string;
  readonly message: MessageCampagne;
  readonly montantCampagne: Centimes;
};

export type ConsequencesScandale = {
  readonly malusDesirabilite: number;
  /** Amende (allégation environnementale trompeuse), 0 pour un autre message. */
  readonly amende: Centimes;
};

export function consequencesScandale(s: ScandaleRevele, r: ReglesCoherence): ConsequencesScandale {
  return {
    malusDesirabilite: r.malusDesirabiliteScandale,
    amende: centimes(s.message === "ecolo" ? Math.round(s.montantCampagne * r.tauxAmendeGreenwashing) : 0),
  };
}

/** L'avertissement avant de payer : toujours pendant l'apprentissage, ensuite seulement avec une étude récente. */
export function avertissementVisible(
  etape: number,
  moisDerniereEtude: number | null,
  moisCourant: number,
  r: ReglesCoherence,
): boolean {
  if (etape <= r.etapeApprentissage) return true;
  return moisDerniereEtude !== null && moisCourant - moisDerniereEtude < r.dureeEtudeMois;
}

/** Phrase d'avertissement, ou null quand le message est tenu. */
export function avertissementCoherence(message: MessageCampagne, c: number, r: ReglesCoherence): string | null {
  if (c >= r.seuilBonus) return null;
  const risque = c < r.seuilScandale;
  const base: Record<MessageCampagne, string> = {
    tendance: "",
    prix_bas: "Tes prix ne sont pas plus bas que ceux du marché : le message « petits prix » ne convaincra pas.",
    luxe: "Ta qualité ou tes prix ne sont pas ceux d'une marque de luxe : le public n'y croira pas.",
    ecolo:
      "Tes fournisseurs et tes ateliers sont mal notés (score ESG) : une campagne écolo serait du greenwashing.",
  };
  return `${base[message]}${risque ? " Risque de scandale, révélé dans les mois qui viennent." : " Effet réduit."}${
    risque && message === "ecolo" ? " Le greenwashing est puni d'une amende." : ""
  }`;
}

/**
 * Réalité des produits à partir du catalogue (qualité visée et prix en ligne de chaque produit
 * vendu) : qualité moyenne et prix moyen rapporté au prix de référence de la gamme.
 */
export function realiteDepuisCatalogue(
  produits: readonly { readonly qualite: number; readonly prixDirect: number }[],
  prixReference: number,
  esg: number | null,
): RealiteProduits {
  const vendus = produits.filter((p) => p.prixDirect > 0);
  if (vendus.length === 0) return { qualiteMoyenne: null, prixRelatif: null, esg };
  const qualiteMoyenne = vendus.reduce((s, p) => s + p.qualite, 0) / vendus.length;
  const prixMoyen = vendus.reduce((s, p) => s + p.prixDirect, 0) / vendus.length;
  return { qualiteMoyenne, prixRelatif: prixReference > 0 ? prixMoyen / prixReference : null, esg };
}

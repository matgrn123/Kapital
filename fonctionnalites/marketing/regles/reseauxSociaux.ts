import type { Parametres } from "@kapital/content";
import { moisCalendaire } from "../../../noyau/regles/moteur/temps.js";
import { centimes, type Centimes } from "../../../noyau/regles/types/primitifs.js";
import type { CoefficientsMarketing, EffetMarketing } from "./types.js";

// Ticket « Réseaux sociaux » (validé le 9 déc. 2026, améliorations 1, 2 et 3 retenues).
// Le joueur achète des affichages : le prix pour 1 000 affichages suit la saison (plus cher en fin
// d'année), le jeu en déduit les personnes touchées, les clics et les achats en ligne. Plusieurs
// campagnes du même mois s'additionnent avant le calcul de l'effet (saturation), et une partie de la
// notoriété gagnée ainsi s'efface vite. Fonctions pures, chiffres lus dans les paramètres reseaux_*.

export type ReglesReseaux = {
  /** Prix de base pour 1 000 affichages (centimes), celui de marketing_cpm_reseaux_sociaux. */
  readonly cpmBase: Centimes;
  /** Coefficient du prix pour chaque mois civil, de janvier (index 0) à décembre (index 11). */
  readonly coefSaison: readonly number[];
  /** Nombre moyen de fois qu'une même personne voit la campagne. */
  readonly repetitionMoyenne: number;
  /** Part des affichages qui donnent un clic. */
  readonly tauxClic: number;
  /** Part des clics qui finissent en achat en ligne. */
  readonly tauxConversion: number;
  /** Part de la notoriété gagnée sur les réseaux qui s'efface vite (le reste s'oublie normalement). */
  readonly partNotorieteEphemere: number;
  /** Vitesse d'effacement de cette part (par mois de jeu) : e^(−v·t). */
  readonly effacementMois: number;
};

export function reglesReseauxDepuisParametres(params: Parametres): ReglesReseaux {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  const coefSaison: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const c = lire(`reseaux_cpm_coef_mois_${String(m).padStart(2, "0")}`);
    if (!(c > 0)) throw new Error(`Le coefficient de saison du mois ${m} doit être positif, reçu ${c}.`);
    coefSaison.push(c);
  }
  const part = lire("reseaux_part_notoriete_ephemere");
  if (!(part >= 0 && part <= 1)) throw new Error(`reseaux_part_notoriete_ephemere doit être entre 0 et 1, reçu ${part}.`);
  const repetition = lire("reseaux_repetition_moyenne");
  if (!(repetition >= 1)) throw new Error(`reseaux_repetition_moyenne doit valoir au moins 1, reçu ${repetition}.`);
  return {
    cpmBase: centimes(lire("marketing_cpm_reseaux_sociaux")),
    coefSaison,
    repetitionMoyenne: repetition,
    tauxClic: lire("reseaux_taux_clic"),
    tauxConversion: lire("reseaux_taux_conversion"),
    partNotorieteEphemere: part,
    effacementMois: lire("reseaux_effacement_notoriete_mois"),
  };
}

/** Coefficient de saison d'un mois de jeu (1 = prix de base, 1,4 = 40 % plus cher). */
export function coefSaisonDuMois(moisJeu: number, r: ReglesReseaux): number {
  return r.coefSaison[moisCalendaire(moisJeu).mois - 1] ?? 1;
}

/** Prix pour 1 000 affichages pendant ce mois de jeu (centimes entiers). */
export function cpmDuMois(moisJeu: number, r: ReglesReseaux): Centimes {
  return centimes(Math.max(1, Math.round(r.cpmBase * coefSaisonDuMois(moisJeu, r))));
}

/** Affichages achetés avec ce budget ce mois-ci (entier). */
export function affichagesAchetes(montant: number, moisJeu: number, r: ReglesReseaux): number {
  if (!(montant > 0)) return 0;
  return Math.floor((montant * 1000) / cpmDuMois(moisJeu, r));
}

export type PorteeCampagne = {
  readonly affichages: number;
  /** Personnes différentes touchées. */
  readonly personnes: number;
  /** Nombre moyen de fois que chacune voit la pub. */
  readonly repetition: number;
  /** Coût pour toucher une personne (centimes, peut être fractionnaire : affichage seulement). */
  readonly coutParPersonne: number;
  readonly clics: number;
  /** Achats en ligne attendus (moyenne, pas forcément entière). */
  readonly achats: number;
  readonly cpm: Centimes;
  readonly coefSaison: number;
};

/** Ce qu'une campagne achète : affichages, personnes touchées, clics et achats attendus. */
export function porteeCampagne(montant: number, moisJeu: number, r: ReglesReseaux): PorteeCampagne {
  const affichages = affichagesAchetes(montant, moisJeu, r);
  const personnes = Math.floor(affichages / r.repetitionMoyenne);
  const clics = Math.floor(affichages * r.tauxClic);
  return {
    affichages,
    personnes,
    repetition: r.repetitionMoyenne,
    coutParPersonne: personnes > 0 ? montant / personnes : 0,
    clics,
    achats: clics * r.tauxConversion,
    cpm: cpmDuMois(moisJeu, r),
    coefSaison: coefSaisonDuMois(moisJeu, r),
  };
}

/** Valeur en euros d'un nombre d'affichages au prix de base : c'est elle qui fait l'effet. */
function eurosEquivalents(affichages: number, r: ReglesReseaux): number {
  return (affichages * r.cpmBase) / 1000 / 100;
}

/**
 * Effet d'une campagne sur les jauges, avec saturation dans le mois : les affichages du mois
 * s'additionnent, et l'effet est k × [ln(1 + E(déjà + nouveaux)) − ln(1 + E(déjà))] × facteur,
 * où E convertit les affichages en euros au prix de base. Trois campagnes dans le mois font donc
 * exactement l'effet d'une seule campagne de la même taille, et un mois cher (saison) donne moins
 * d'affichages, donc moins d'effet, pour le même budget. `facteur` : la cohérence du message.
 */
export function effetReseaux(
  affichagesDejaDuMois: number,
  affichagesNouveaux: number,
  c: CoefficientsMarketing,
  r: ReglesReseaux,
  facteur = 1,
): EffetMarketing {
  const a = c.actions.reseaux_sociaux;
  const avant = Math.log(1 + eurosEquivalents(Math.max(0, affichagesDejaDuMois), r));
  const apres = Math.log(1 + eurosEquivalents(Math.max(0, affichagesDejaDuMois) + Math.max(0, affichagesNouveaux), r));
  const m = apres - avant;
  return { deltaNotoriete: a.kNotoriete * m * facteur, deltaDesirabilite: a.kDesirabilite * m * facteur };
}

/** Partie éphémère de la notoriété après une durée : elle s'efface en e^(−v·t). */
export function effacerNotorieteReseaux(partEphemere: number, dureeMois: number, r: ReglesReseaux): number {
  if (!(partEphemere > 0)) return 0;
  return partEphemere * Math.exp(-r.effacementMois * dureeMois);
}

/**
 * Notoriété totale et sa partie éphémère après une campagne qui ajoute `gain` points : la part
 * éphémère du gain rejoint la réserve, jamais au-delà de la notoriété totale (bornée à 100).
 */
export function notorieteApresCampagne(
  avant: { readonly notoriete: number; readonly notorieteReseaux: number },
  gain: number,
  r: ReglesReseaux,
): { readonly notoriete: number; readonly notorieteReseaux: number } {
  const notoriete = Math.max(0, Math.min(100, avant.notoriete + gain));
  const reserve = Math.max(0, Math.min(avant.notorieteReseaux, avant.notoriete)) + Math.max(0, gain) * r.partNotorieteEphemere;
  return { notoriete, notorieteReseaux: Math.min(reserve, notoriete) };
}

/**
 * Achats en ligne attendus ce mois-ci grâce aux campagnes du mois, répartis à parts égales entre
 * les produits vendus en ligne (clé : identifiant du produit).
 */
export function achatsReseauxParProduit(
  montantsDuMois: readonly number[],
  moisJeu: number,
  produitsVendus: readonly string[],
  r: ReglesReseaux,
): Record<string, number> {
  if (produitsVendus.length === 0) return {};
  const achats = montantsDuMois.reduce((s, m) => s + porteeCampagne(m, moisJeu, r).achats, 0);
  if (!(achats > 0)) return {};
  const parProduit = achats / produitsVendus.length;
  const sortie: Record<string, number> = {};
  for (const p of produitsVendus) sortie[p] = (sortie[p] ?? 0) + parProduit;
  return sortie;
}

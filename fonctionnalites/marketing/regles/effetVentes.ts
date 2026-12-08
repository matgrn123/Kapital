import type { Parametres } from "@kapital/content";
import { calculerVentesMois } from "../../../noyau/regles/marche/ventesMois.js";
import type { EtatMarque, Gamme } from "../../../noyau/regles/types/entreprise.js";
import { centimes, idEntreprise, idProduit, moisJeu } from "../../../noyau/regles/types/primitifs.js";
import type { Entreprise } from "../../../noyau/regles/types/entreprise.js";
import { effetAction } from "./jauges.js";
import type { CoefficientsMarketing, DepenseMarketing } from "./types.js";

// Ticket « Effet sur les ventes » (carte vierge, validé le 8 déc. 2026) : rendre visible le lien
// entre les jauges et les ventes. Les chiffres viennent du même calcul que le moteur
// (calculerVentesMois, un mois, vente en ligne et revendeurs, hors boutique) : l'écran ne
// décide de rien, il compare deux états de la marque. Fonctions pures.

export type ProduitVendu = {
  readonly produit: string;
  readonly qualite: number;
  /** Prix TTC en centimes ; 0 = pas vendu sur ce canal. */
  readonly prixDirect: number;
  readonly prixRevendeur: number;
};

export type VentesEstimees = { readonly pieces: number; readonly chiffreAffairesTtc: number };

/** Demande d'un mois (pièces et chiffre d'affaires TTC) pour une marque donnée, stock illimité. */
export function ventesEstimees(
  gamme: Gamme,
  produits: readonly ProduitVendu[],
  marque: EtatMarque,
  mois: number,
  params: Parametres,
): VentesEstimees {
  const entreprise = {
    id: idEntreprise("estimation"),
    gamme,
    statut: "active",
    marque,
    catalogue: produits.map((p) => ({
      produit: idProduit(p.produit),
      qualiteVisee: p.qualite,
      prix: { vente_directe: centimes(Math.round(p.prixDirect)), revendeur: centimes(Math.round(p.prixRevendeur)) },
      productionMensuelleCible: 0,
    })),
  } as unknown as Entreprise;
  const ventes = calculerVentesMois(
    { moisCourant: moisJeu(mois), entreprises: [entreprise], prixMatieres: [], franges: [], evenements: [] },
    1,
    params,
  ).filter((v) => v.canal !== "boutique");
  return {
    pieces: ventes.reduce((s, v) => s + v.quantite, 0),
    chiffreAffairesTtc: ventes.reduce((s, v) => s + v.quantite * v.prixUnitaireCentimes, 0),
  };
}

const borner = (x: number) => Math.max(0, Math.min(100, x));

/**
 * Clients en plus (en part de la demande actuelle : 0,25 = +25 %) pour +N points sur une jauge.
 * En part plutôt qu'en pièces : la taille du marché n'est pas encore calibrée (lot C), et les
 * ventes réelles sont plafonnées par le stock.
 */
export function effetDePoints(
  gamme: Gamme,
  produits: readonly ProduitVendu[],
  marque: EtatMarque,
  jauge: "notoriete" | "desirabilite",
  points: number,
  mois: number,
  params: Parametres,
): number {
  const avant = ventesEstimees(gamme, produits, marque, mois, params).pieces;
  const apres = ventesEstimees(gamme, produits, { ...marque, [jauge]: borner(marque[jauge] + points) }, mois, params).pieces;
  return avant > 0 ? apres / avant - 1 : 0;
}

export type RapportMarketing = {
  /** Dépenses marketing du mois, en centimes. */
  readonly depense: number;
  /** Points apportés par les actions du mois (effet moyen, sans l'aléa). */
  readonly pointsNotoriete: number;
  readonly pointsDesirabilite: number;
  /** Ventes par mois avec la marque actuelle, et sans les actions du mois. */
  readonly ventesAvec: VentesEstimees;
  readonly ventesSans: VentesEstimees;
  /** Clients en plus grâce aux actions du mois, en part de la demande sans elles (0,25 = +25 %). */
  readonly gainClients: number;
};

/**
 * « Ce que ton marketing a rapporté » : la marque telle qu'elle est, comparée à la même marque
 * sans les actions du mois (leurs points retirés). La différence de ventes est une estimation
 * sur un mois ; les points gagnés continuent d'agir les mois suivants, en s'effaçant.
 */
export function rapportMarketing(
  gamme: Gamme,
  produits: readonly ProduitVendu[],
  marque: EtatMarque,
  depensesDuMois: readonly DepenseMarketing[],
  mois: number,
  params: Parametres,
  c: CoefficientsMarketing,
): RapportMarketing {
  let pointsNotoriete = 0;
  let pointsDesirabilite = 0;
  for (const d of depensesDuMois) {
    const e = effetAction(d, c);
    pointsNotoriete += e.deltaNotoriete;
    pointsDesirabilite += e.deltaDesirabilite;
  }
  const sans: EtatMarque = {
    ...marque,
    notoriete: borner(marque.notoriete - pointsNotoriete),
    desirabilite: borner(marque.desirabilite - pointsDesirabilite),
  };
  const ventesAvec = ventesEstimees(gamme, produits, marque, mois, params);
  const ventesSans = ventesEstimees(gamme, produits, sans, mois, params);
  return {
    depense: depensesDuMois.reduce((s, d) => s + d.montant, 0),
    pointsNotoriete,
    pointsDesirabilite,
    ventesAvec,
    ventesSans,
    gainClients: ventesSans.pieces > 0 ? ventesAvec.pieces / ventesSans.pieces - 1 : 0,
  };
}

import type { Parametres } from "@kapital/content";
import {
  bonusChoix,
  bonusImage,
  detailAttrait,
  reglesImageMarcheDepuisParametres,
  segmentDepuisParametres,
} from "../../../noyau/regles/marche/attraction.js";
import { PRIX_REFERENCE_PAR_GAMME_FALLBACK } from "../../../noyau/regles/marche/ventesMois.js";
import type { DetailAttrait } from "../../../noyau/regles/marche/types.js";
import type { Gamme, ImageMarque } from "../../../noyau/regles/types/entreprise.js";
import { centimes, idEntreprise } from "../../../noyau/regles/types/primitifs.js";

// Ticket « Attractivité de l'offre » (carte vierge, validé le 8 déc. 2026) : montrer au joueur
// pourquoi son offre attire ou non, morceau par morceau, face à l'offre moyenne du marché
// (la frange concurrentielle du moteur), et lui dire quoi corriger. Fonctions pures.

export type OffreJoueur = {
  readonly gamme: Gamme;
  readonly qualite: number;
  readonly prix: number;
  readonly notoriete: number;
  readonly desirabilite: number;
  readonly image?: ImageMarque;
  /** 1 chez les revendeurs, 0 en vente directe. */
  readonly presenceRevendeur: number;
  readonly nombreProduits: number;
  /** Attrait perdu après une rupture le mois dernier (ticket « Disponibilité »). */
  readonly malusRupture?: number;
};

export type ComparaisonAttrait = {
  readonly joueur: DetailAttrait;
  readonly marche: DetailAttrait;
  readonly prixReference: number;
};

/** Attrait du joueur et de l'offre moyenne du marché, sur le prix de référence de la gamme. */
export function comparerAuMarche(o: OffreJoueur, params: Parametres): ComparaisonAttrait {
  const prixReference = PRIX_REFERENCE_PAR_GAMME_FALLBACK[o.gamme];
  const segment = segmentDepuisParametres(params, o.gamme, prixReference);
  const r = reglesImageMarcheDepuisParametres(params);
  const joueur = detailAttrait(
    {
      entreprise: idEntreprise("joueur"),
      qualite: o.qualite,
      notoriete: o.notoriete,
      desirabilite: o.desirabilite,
      presenceRevendeur: o.presenceRevendeur,
      prix: centimes(Math.max(1, Math.round(o.prix))),
      bonusImage: bonusImage(o.image, o.gamme, r),
      bonusChoix: bonusChoix(o.nombreProduits, r),
      ...(o.malusRupture ? { malusRupture: o.malusRupture } : {}),
    },
    segment,
  );
  const marche = detailAttrait({ entreprise: idEntreprise("marche"), ...segment.frange, presenceRevendeur: o.presenceRevendeur }, segment);
  return { joueur, marche, prixReference };
}

export type MorceauAttrait = "qualite" | "marque" | "distribution" | "prix" | "image" | "choix" | "disponibilite";

export const MORCEAUX_ATTRAIT: readonly MorceauAttrait[] = [
  "qualite",
  "prix",
  "marque",
  "image",
  "distribution",
  "choix",
  "disponibilite",
];

export const NOMS_MORCEAUX: Readonly<Record<MorceauAttrait, string>> = {
  qualite: "Qualité",
  prix: "Prix",
  marque: "Notoriété et désirabilité",
  image: "Image",
  distribution: "Revendeurs",
  choix: "Choix",
  disponibilite: "Disponibilité",
};

function pourcent(x: number): string {
  return `${Math.round(Math.abs(x) * 100)} %`;
}

/**
 * Conseils : le morceau qui coûte le plus de clients face au marché, et celui qui en rapporte le
 * plus. Aucun conseil quand l'offre fait jeu égal partout.
 */
export function conseilsAttrait(o: OffreJoueur, c: ComparaisonAttrait): string[] {
  const ecarts = MORCEAUX_ATTRAIT.map((m) => ({ m, e: c.joueur[m] - c.marche[m] })).sort((a, b) => a.e - b.e);
  const conseils: string[] = [];
  const pire = ecarts[0]!;
  if (pire.e < 0) {
    const ecartPrix = o.prix / c.prixReference - 1;
    const textes: Record<MorceauAttrait, string> = {
      qualite: `Ta qualité (${Math.round(o.qualite)}) est en dessous de celle du marché : c'est ce qui te coûte le plus de clients.`,
      prix: `Ton prix est ${pourcent(ecartPrix)} au-dessus du prix de référence de ta gamme : c'est ce qui te coûte le plus de clients.`,
      marque: "Ta marque est moins connue ou moins désirée que la moyenne : publicité, influenceurs et relations presse la feront monter.",
      image: "Ton image ne correspond pas à ce que cherchent les clients de ta gamme : choisis des actions qui la rapprochent de leurs goûts.",
      distribution: "Tu n'es pas chez les revendeurs, contrairement à une partie du marché.",
      choix: "Tu proposes peu de produits : un peu plus de choix attire un peu plus de clients.",
      disponibilite:
        "Tu as manqué de stock le mois dernier : les clients déçus s'en souviennent ce mois-ci. Garde de l'avance sur la demande.",
    };
    conseils.push(textes[pire.m]);
  }
  const meilleur = ecarts[ecarts.length - 1]!;
  if (meilleur.e > 0) conseils.push(`Ton point fort : ${NOMS_MORCEAUX[meilleur.m].toLowerCase()}.`);
  return conseils;
}

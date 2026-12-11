import type { Parametres } from "@kapital/content";
import { AXES_IMAGE } from "../../../noyau/regles/marche/attraction.js";
import type { ActionMarketing } from "../../../noyau/regles/types/decision.js";
import type { AxeImage, ImageMarque } from "../../../noyau/regles/types/entreprise.js";
import { ACTIONS_MARKETING, honorairesMarketing } from "./jauges.js";
import type { CoefficientsMarketing, DepenseMarketing } from "./types.js";

// Ticket « Image perçue » (carte vierge, validé le 8 déc. 2026) : ce que la marque évoque, sur
// quatre axes de 0 à 100 (luxe, tendance, éthique, prix bas). Chaque action marketing pousse
// certains axes, la qualité des produits tire le luxe et le prix bas, et une image qui dit à la
// fois « luxe » et « prix bas » est brouillée : elle coûte de la désirabilité chaque mois.
// Fonctions pures, chiffres lus dans les paramètres (image_*).

export type ReglesImage = {
  /** Points d'image = k × ln(1 + budget utile en euros) × poids de l'action sur l'axe. */
  readonly kAction: number;
  /** Poids de chaque action sur chaque axe (0 quand l'action ne touche pas l'axe). */
  readonly poids: Readonly<Record<ActionMarketing, Readonly<Record<AxeImage, number>>>>;
  readonly decroissanceMois: number;
  /** Vitesse à laquelle luxe et prix bas se rapprochent de ce que disent les produits. */
  readonly attractionProduitsMois: number;
  /** Vitesse à laquelle l'axe éthique se rapproche du vrai score ESG (ticket « Score ESG »). */
  readonly attractionEsgMois: number;
  readonly seuilIncoherence: number;
  readonly malusIncoherenceMois: number;
  readonly seuilResume: number;
};

export const IMAGE_NEUTRE: ImageMarque = { luxe: 0, tendance: 0, ethique: 0, prixBas: 0 };

function cleAxe(axe: AxeImage): string {
  return axe === "prixBas" ? "prix_bas" : axe;
}

export function reglesImageDepuisParametres(params: Parametres): ReglesImage {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  const poids = {} as Record<ActionMarketing, Record<AxeImage, number>>;
  for (const action of ACTIONS_MARKETING) {
    const parAxe = {} as Record<AxeImage, number>;
    // Un axe sans paramètre n'est pas touché par l'action (poids 0).
    for (const axe of AXES_IMAGE) parAxe[axe] = params[`image_poids_${action}_${cleAxe(axe)}`]?.valeur ?? 0;
    poids[action] = parAxe;
  }
  return {
    kAction: lire("image_k_action"),
    poids,
    decroissanceMois: lire("image_decroissance_mois"),
    attractionProduitsMois: lire("image_attraction_produits_mois"),
    attractionEsgMois: lire("image_attraction_esg_mois"),
    seuilIncoherence: lire("image_seuil_incoherence"),
    malusIncoherenceMois: lire("image_malus_incoherence_mois"),
    seuilResume: lire("image_seuil_resume"),
  };
}

function borner(x: number): number {
  return Math.max(0, Math.min(100, x));
}

/** Points d'image apportés par une dépense, axe par axe. */
export function effetImage(depense: DepenseMarketing, r: ReglesImage, c: CoefficientsMarketing): ImageMarque {
  const utile = depense.montant - honorairesMarketing(depense.action, depense.montant, c);
  const m = Math.log(1 + Math.max(0, utile / 100)) * (depense.alea ?? 1);
  const p = r.poids[depense.action];
  return {
    luxe: r.kAction * m * p.luxe,
    tendance: r.kAction * m * p.tendance,
    ethique: r.kAction * m * p.ethique,
    prixBas: r.kAction * m * p.prixBas,
  };
}

/**
 * Image après une durée (en mois, peut être fractionnaire) : les axes s'effacent lentement,
 * luxe et prix bas se rapprochent de ce que disent les produits (qualité moyenne du catalogue,
 * de 0 à 100 ; null sans produit), l'axe éthique se rapproche du vrai score ESG (null tant que
 * la marque n'a rien acheté), puis les dépenses ajoutent leurs points.
 */
export function fluxImage(
  image: ImageMarque | undefined,
  dureeMois: number,
  depenses: readonly DepenseMarketing[],
  qualiteMoyenne: number | null,
  r: ReglesImage,
  c: CoefficientsMarketing,
  scoreEsg: number | null = null,
): ImageMarque {
  if (dureeMois < 0) throw new Error(`dureeMois doit être >= 0, reçu ${dureeMois}.`);
  const i = image ?? IMAGE_NEUTRE;
  const d = r.decroissanceMois;
  const garde = Math.exp(-d * dureeMois);
  let tendance = i.tendance * garde;
  let ethique = i.ethique * garde;
  let luxe = i.luxe * garde;
  let prixBas = i.prixBas * garde;
  if (qualiteMoyenne !== null) {
    // Solution exacte de dx/dt = −d·x + v·(cible − x) : le résultat ne dépend pas du découpage
    // de la durée (un mois en bloc = le même mois pas à pas).
    const q = borner(qualiteMoyenne);
    const v = r.attractionProduitsMois;
    const facteur = Math.exp(-(d + v) * dureeMois);
    const equilibre = (cible: number) => (d + v > 0 ? (v * cible) / (d + v) : 0);
    const vers = (x: number, cible: number) => equilibre(cible) + (x - equilibre(cible)) * facteur;
    luxe = vers(i.luxe, q);
    prixBas = vers(i.prixBas, 100 - q);
  }
  if (scoreEsg !== null) {
    // Même solution exacte : une marque ne reste pas « engagée » longtemps si ses achats ne le
    // sont pas (et inversement, de vrais efforts finissent par se voir).
    const v = r.attractionEsgMois;
    const facteur = Math.exp(-(d + v) * dureeMois);
    const equilibre = d + v > 0 ? (v * borner(scoreEsg)) / (d + v) : 0;
    ethique = equilibre + (i.ethique - equilibre) * facteur;
  }
  for (const d of depenses) {
    const e = effetImage(d, r, c);
    luxe += e.luxe;
    tendance += e.tendance;
    ethique += e.ethique;
    prixBas += e.prixBas;
  }
  return { luxe: borner(luxe), tendance: borner(tendance), ethique: borner(ethique), prixBas: borner(prixBas) };
}

/** Vrai quand l'image dit à la fois « luxe » et « prix bas » : le public ne sait plus quoi penser. */
export function imageBrouillee(image: ImageMarque | undefined, r: ReglesImage): boolean {
  return !!image && image.luxe > r.seuilIncoherence && image.prixBas > r.seuilIncoherence;
}

/** Désirabilité perdue sur la durée quand l'image est brouillée, 0 sinon. */
export function malusIncoherence(image: ImageMarque | undefined, dureeMois: number, r: ReglesImage): number {
  return imageBrouillee(image, r) ? r.malusIncoherenceMois * Math.max(0, dureeMois) : 0;
}

const MOTS: Record<AxeImage, string> = {
  luxe: "haut de gamme",
  tendance: "tendance",
  ethique: "engagée",
  prixBas: "accessible",
};

/** Une phrase qui résume l'image : « Marque tendance et accessible ». */
export function resumeImage(image: ImageMarque | undefined, r: ReglesImage): string {
  if (!image) return "Marque encore sans image : le public ne sait pas ce qu'elle représente.";
  const forts = AXES_IMAGE.filter((a) => image[a] >= r.seuilResume).sort((a, b) => image[b] - image[a]);
  if (forts.length === 0) return "Marque encore sans image : le public ne sait pas ce qu'elle représente.";
  const mots = forts.map((a) => MOTS[a]);
  const liste = mots.length === 1 ? mots[0]! : `${mots.slice(0, -1).join(", ")} et ${mots[mots.length - 1]!}`;
  const phrase = `Marque ${liste}.`;
  return imageBrouillee(image, r) ? `${phrase.slice(0, -1)}, mais l'image est brouillée : luxe et petits prix à la fois.` : phrase;
}

/** Image lue en base (jsonb) ou reçue d'ailleurs : les quatre axes numériques, sinon absente. */
export function imageDepuisDonnees(x: unknown): ImageMarque | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as Record<string, unknown>;
  const nombre = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!nombre(o.luxe) || !nombre(o.tendance) || !nombre(o.ethique) || !nombre(o.prixBas)) return undefined;
  return { luxe: o.luxe, tendance: o.tendance, ethique: o.ethique, prixBas: o.prixBas };
}

import type { Parametres } from "@kapital/content";
import type { AxeImage, Gamme, ImageMarque } from "../types/entreprise.js";
import { centimes, type Centimes } from "../types/primitifs.js";
import type {
  CoefficientsAttraction,
  DetailAttrait,
  OffreEntreprise,
  PreferencesImage,
  ReglesImageMarche,
  OffreFrange,
  PartsSegment,
  SegmentAttraction,
} from "./types.js";

function logPositif(x: number): number {
  return Math.log(Math.max(1, x));
}

/** Coefficient de prix ressenti : plus la marque est désirée, moins le prix fait fuir. */
export function coefficientPrixRessenti(desirabilite: number, c: CoefficientsAttraction): number {
  const s = c.sensibilitePrixDesirabilite ?? 0;
  return c.prix * Math.max(0.2, 1 - (s * (desirabilite - 50)) / 100);
}

export function attrait(
  qualite: number,
  notoriete: number,
  desirabilite: number,
  presenceRevendeur: number,
  prix: Centimes,
  prixReference: Centimes,
  c: CoefficientsAttraction,
): number {
  if (prix <= 0 || prixReference <= 0) {
    throw new Error("prix et prixReference doivent être strictement positifs");
  }
  return (
    c.qualite * logPositif(qualite) +
    c.notoriete * logPositif(notoriete) +
    c.desirabilite * logPositif(desirabilite) +
    c.presenceRevendeur * presenceRevendeur -
    coefficientPrixRessenti(desirabilite, c) * Math.log(prix / prixReference)
  );
}

export function attraitOffreEntreprise(
  o: OffreEntreprise,
  segment: SegmentAttraction,
): number {
  return (
    attrait(
      o.qualite,
      o.notoriete,
      o.desirabilite,
      o.presenceRevendeur,
      o.prix,
      segment.prixReference,
      segment.coefficients,
    ) +
    (o.bonusImage ?? 0) +
    (o.bonusChoix ?? 0) -
    (o.malusRupture ?? 0)
  );
}

/** Attrait d'une offre morceau par morceau : la somme vaut attraitOffreEntreprise. */
export function detailAttrait(o: OffreEntreprise, segment: SegmentAttraction): DetailAttrait {
  const c = segment.coefficients;
  if (o.prix <= 0 || segment.prixReference <= 0) {
    throw new Error("prix et prixReference doivent être strictement positifs");
  }
  const qualite = c.qualite * logPositif(o.qualite);
  const marque = c.notoriete * logPositif(o.notoriete) + c.desirabilite * logPositif(o.desirabilite);
  const distribution = c.presenceRevendeur * o.presenceRevendeur;
  const prix = -coefficientPrixRessenti(o.desirabilite, c) * Math.log(o.prix / segment.prixReference);
  const image = o.bonusImage ?? 0;
  const choix = o.bonusChoix ?? 0;
  const disponibilite = -(o.malusRupture ?? 0);
  return {
    qualite,
    marque,
    distribution,
    prix,
    image,
    choix,
    disponibilite,
    total: qualite + marque + distribution + prix + image + choix + disponibilite,
  };
}

export const AXES_IMAGE: readonly AxeImage[] = ["luxe", "tendance", "ethique", "prixBas"];

/**
 * Accord entre l'image d'une marque et ce que recherchent les clients de la gamme :
 * somme des préférences × axe / 100. 0 sans image (marque neutre, comme la frange).
 */
export function adequationImage(image: ImageMarque | undefined, preferences: PreferencesImage): number {
  if (!image) return 0;
  return AXES_IMAGE.reduce((s, axe) => s + preferences[axe] * (Math.max(0, Math.min(100, image[axe])) / 100), 0);
}

/** Attrait en plus dû à l'image, pour une gamme. */
export function bonusImage(image: ImageMarque | undefined, gamme: Gamme, r: ReglesImageMarche): number {
  return r.coefficientImage[gamme] * adequationImage(image, r.preferences[gamme]);
}

/** Attrait en plus dû au choix : coefficient × ln(nombre de produits), 0 pour un seul produit. */
export function bonusChoix(nombreProduits: number, r: ReglesImageMarche): number {
  return nombreProduits > 1 ? r.coefficientChoix * Math.log(nombreProduits) : 0;
}

export function reglesImageMarcheDepuisParametres(params: Parametres): ReglesImageMarche {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  const gammes: readonly Gamme[] = ["entree", "milieu", "haut"];
  const coefficientImage = {} as Record<Gamme, number>;
  const preferences = {} as Record<Gamme, PreferencesImage>;
  for (const g of gammes) {
    coefficientImage[g] = lire(`attraction_${g}_image`);
    const pref = {} as Record<AxeImage, number>;
    for (const axe of AXES_IMAGE) pref[axe] = lire(`attraction_${g}_image_${axe === "prixBas" ? "prix_bas" : axe}`);
    preferences[g] = pref;
  }
  return { coefficientImage, preferences, coefficientChoix: lire("attraction_choix") };
}

export function attraitOffreFrange(
  f: OffreFrange,
  segment: SegmentAttraction,
): number {
  return attrait(
    f.qualite,
    f.notoriete,
    f.desirabilite,
    f.presenceRevendeur,
    f.prix,
    segment.prixReference,
    segment.coefficients,
  );
}

export function partsDeMarche(
  segment: SegmentAttraction,
  offres: readonly OffreEntreprise[],
): PartsSegment {
  const attraitFrange = attraitOffreFrange(segment.frange, segment);
  const attraitsFirmes = offres.map((o) => ({
    id: o.entreprise,
    att: attraitOffreEntreprise(o, segment),
  }));
  const expFrange = segment.poidsFrange * Math.exp(attraitFrange);
  const expFirmes = attraitsFirmes.map((a) => Math.exp(a.att));
  const total = expFrange + expFirmes.reduce((s, x) => s + x, 0);
  const parts: Record<string, number> = {};
  for (let i = 0; i < attraitsFirmes.length; i++) {
    parts[attraitsFirmes[i]!.id] = expFirmes[i]! / total;
  }
  return {
    parts,
    partFrange: expFrange / total,
  };
}

export function coefficientsPourGamme(
  params: Parametres,
  gamme: Gamme,
): CoefficientsAttraction {
  const prefixe = `attraction_${gamme}_`;
  const cle = (champ: string) => `${prefixe}${champ}`;
  const lire = (champ: string): number => {
    const p = params[cle(champ)];
    if (!p) {
      throw new Error(`Paramètre manquant : ${cle(champ)}`);
    }
    return p.valeur;
  };
  return {
    qualite: lire("qualite"),
    notoriete: lire("notoriete"),
    desirabilite: lire("desirabilite"),
    presenceRevendeur: lire("presence_revendeur"),
    prix: lire("prix"),
    sensibilitePrixDesirabilite: params["attraction_desirabilite_sensibilite_prix"]?.valeur ?? 0,
  };
}

export function frangeStandard(prixReference: Centimes): OffreFrange {
  return {
    qualite: 50,
    notoriete: 50,
    desirabilite: 50,
    presenceRevendeur: 0.5,
    prix: prixReference,
  };
}

export function segmentDepuisParametres(
  params: Parametres,
  gamme: Gamme,
  prixReferenceCentimes: number,
): SegmentAttraction {
  const prixRef = centimes(prixReferenceCentimes);
  const poidsParam = params[`poids_frange_${gamme}`];
  return {
    gamme,
    prixReference: prixRef,
    coefficients: coefficientsPourGamme(params, gamme),
    frange: frangeStandard(prixRef),
    poidsFrange: poidsParam?.valeur ?? 1,
  };
}

import type { Parametres } from "@kapital/content";
import type { DisponibiliteMois, DisponibiliteProduit } from "../../../noyau/regles/types/entreprise.js";

// Ticket « Disponibilité (rupture de stock) » (carte vierge, validé le 8 déc. 2026) : un client
// qui ne trouve pas son produit part en partie chez un concurrent (PNJ ou autre joueur), et se
// méfie le mois suivant (mémoire d'un mois, réponse de Mathieu). Fonctions pures, chiffres lus
// dans les paramètres (disponibilite_*).

export type ReglesDisponibilite = {
  /** Points d'attrait (échelle du modèle d'attraction) retirés pour un produit 100 % en rupture le mois dernier. */
  readonly malusAttraitRupture: number;
  /** Taux de rupture d'un produit au-delà duquel le mois compte comme « en rupture ». */
  readonly seuilRupture: number;
  /** Taux de rupture global au-delà duquel la désirabilité baisse à la clôture. */
  readonly seuilMalusDesirabilite: number;
  readonly malusDesirabilite: number;
  /** Alerte quand le stock couvre moins de N jours de demande. */
  readonly joursAlerte: number;
  /** Brève au journal à partir de N mois de rupture d'affilée. */
  readonly moisBreve: number;
  /** Jours d'un mois, pour passer de la demande du mois à la demande par jour. */
  readonly joursParMois: number;
};

export function reglesDisponibiliteDepuisParametres(params: Parametres): ReglesDisponibilite {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  return {
    malusAttraitRupture: lire("disponibilite_malus_attrait_rupture"),
    seuilRupture: lire("disponibilite_seuil_rupture"),
    seuilMalusDesirabilite: lire("disponibilite_seuil_malus_desirabilite"),
    malusDesirabilite: lire("disponibilite_malus_desirabilite"),
    joursAlerte: lire("disponibilite_jours_alerte"),
    moisBreve: lire("disponibilite_mois_breve"),
    joursParMois: lire("disponibilite_jours_par_mois"),
  };
}

export function tauxRupture(p: { demandees: number; servies: number } | undefined): number {
  if (!p || p.demandees <= 0) return 0;
  return Math.max(0, Math.min(1, (p.demandees - p.servies) / p.demandees));
}

/**
 * Bilan du mois, par produit, à partir de la demande et des ventes cumulées par « produit|canal ».
 * La boutique est à part : sa demande non servie vient aussi du nombre de vendeurs.
 */
export function disponibiliteDuMois(
  demandeParLigne: Readonly<Record<string, number>>,
  serviParLigne: Readonly<Record<string, number>>,
  mois: number,
  precedente: DisponibiliteMois | undefined,
  r: ReglesDisponibilite,
): DisponibiliteMois {
  const produits: Record<string, { demandees: number; servies: number }> = {};
  for (const [cle, demande] of Object.entries(demandeParLigne)) {
    const [produit, canal] = cle.split("|") as [string, string];
    if (canal === "boutique") continue;
    const p = (produits[produit] ??= { demandees: 0, servies: 0 });
    p.demandees += demande;
    p.servies += serviParLigne[cle] ?? 0;
  }
  const suite = precedente && precedente.mois === mois - 1 ? precedente.produits : {};
  const resultat: Record<string, DisponibiliteProduit> = {};
  for (const [produit, p] of Object.entries(produits)) {
    const enRupture = tauxRupture(p) > r.seuilRupture;
    resultat[produit] = { ...p, moisRupture: enRupture ? (suite[produit]?.moisRupture ?? 0) + 1 : 0 };
  }
  return { mois, produits: resultat };
}

/** Points d'attrait perdus ce mois par un produit, d'après la rupture du mois précédent (mémoire d'un mois). */
export function malusAttraitRupture(
  dispo: DisponibiliteMois | undefined,
  produit: string,
  moisCourant: number,
  r: ReglesDisponibilite,
): number {
  if (!dispo || dispo.mois !== moisCourant - 1) return 0;
  return r.malusAttraitRupture * tauxRupture(dispo.produits[produit]);
}

/** Pièces demandées et non servies sur le mois, tous produits. */
export function clientsPerdus(dispo: DisponibiliteMois): number {
  return Object.values(dispo.produits).reduce((s, p) => s + Math.max(0, p.demandees - p.servies), 0);
}

/** Points de désirabilité perdus à la clôture quand trop de clients sont repartis les mains vides. */
export function malusDesirabiliteRupture(dispo: DisponibiliteMois, r: ReglesDisponibilite): number {
  const demandees = Object.values(dispo.produits).reduce((s, p) => s + p.demandees, 0);
  if (demandees <= 0) return 0;
  return clientsPerdus(dispo) / demandees > r.seuilMalusDesirabilite ? r.malusDesirabilite : 0;
}

/** Produits en rupture depuis au moins N mois d'affilée : de quoi faire une brève au journal. */
export function rupturesProlongees(dispo: DisponibiliteMois, r: ReglesDisponibilite): string[] {
  return Object.entries(dispo.produits)
    .filter(([, p]) => p.moisRupture >= r.moisBreve)
    .map(([produit]) => produit)
    .sort();
}

/** Jours que le stock couvre au rythme de la demande du dernier mois clos (null : pas de demande connue). */
export function joursDeStock(stock: number, demandeMois: number | undefined, r: ReglesDisponibilite): number | null {
  if (demandeMois === undefined || demandeMois <= 0) return null;
  return Math.floor((Math.max(0, stock) * r.joursParMois) / demandeMois);
}

export type NiveauStock = "ok" | "alerte" | "rupture";

export function niveauStock(jours: number | null, stock: number, r: ReglesDisponibilite): NiveauStock {
  if (stock <= 0) return "rupture";
  if (jours !== null && jours < r.joursAlerte) return "alerte";
  return "ok";
}

/** Ruptures d'un concurrent, telles que lues en base pour répartir ses clients perdus. */
export type RuptureConcurrent = {
  readonly entreprise: string;
  readonly gamme: string;
  readonly dispo: DisponibiliteMois;
};

/**
 * Clients récupérés par une entreprise, en pièces par mois et par produit : chaque concurrent
 * de la même gamme qui a manqué de stock le mois dernier voit ses clients perdus se répartir
 * à parts égales entre les autres vendeurs du produit dans la gamme et le reste du marché
 * (la frange, qui compte pour un).
 */
export function clientsRecuperes(
  cible: { readonly entreprise: string; readonly gamme: string; readonly produitsVendus: readonly string[] },
  concurrents: readonly RuptureConcurrent[],
  vendeursParProduit: Readonly<Record<string, readonly string[]>>,
  moisCourant: number,
): Record<string, number> {
  const resultat: Record<string, number> = {};
  for (const c of concurrents) {
    if (c.entreprise === cible.entreprise || c.gamme !== cible.gamme || c.dispo.mois !== moisCourant - 1) continue;
    for (const [produit, p] of Object.entries(c.dispo.produits)) {
      const perdus = p.demandees - p.servies;
      if (perdus <= 0 || !cible.produitsVendus.includes(produit)) continue;
      const autres = (vendeursParProduit[produit] ?? []).filter((id) => id !== c.entreprise);
      const parts = autres.length + 1; // + la frange
      resultat[produit] = (resultat[produit] ?? 0) + perdus / parts;
    }
  }
  return resultat;
}

/** Valide la colonne jsonb lue en base. */
export function disponibiliteDepuisDonnees(x: unknown): DisponibiliteMois | undefined {
  if (typeof x !== "object" || x === null) return undefined;
  const o = x as { mois?: unknown; produits?: unknown };
  if (typeof o.mois !== "number" || typeof o.produits !== "object" || o.produits === null) return undefined;
  const produits: Record<string, DisponibiliteProduit> = {};
  for (const [k, v] of Object.entries(o.produits as Record<string, unknown>)) {
    const p = v as { demandees?: unknown; servies?: unknown; moisRupture?: unknown };
    if (typeof p?.demandees !== "number" || typeof p.servies !== "number") continue;
    produits[k] = { demandees: p.demandees, servies: p.servies, moisRupture: typeof p.moisRupture === "number" ? p.moisRupture : 0 };
  }
  return { mois: o.mois, produits };
}

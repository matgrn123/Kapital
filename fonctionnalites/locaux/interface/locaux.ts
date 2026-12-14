// 3D-7 : une société peut avoir plusieurs locaux (table workshops). Fonctions pures partagées par
// les routes et les écrans : quel local viser, quel local afficher. Locaux : les quatre types de
// local (onglets de l'écran), les deux villes, ce que permet chaque local.

import type { CategorieBatiment, TypeBatiment } from "@kapital/content";

/** Les types de local de l'écran, dans l'ordre des onglets. Le magasin est la « boutique » du catalogue. */
export const TYPES_LOCAUX = ["bureau", "atelier", "usine", "magasin"] as const;
export type TypeLocal = (typeof TYPES_LOCAUX)[number];
export type VilleAffichee = "petite" | "grande";

const LIBELLES_TYPES: Readonly<Record<TypeLocal, string>> = {
  bureau: "Bureau",
  atelier: "Atelier",
  usine: "Usine",
  magasin: "Magasin",
};

export function libelleType(type: TypeLocal): string {
  return LIBELLES_TYPES[type];
}

export function libelleVille(ville: VilleAffichee): string {
  return ville === "grande" ? "Grande ville" : "Petite ville";
}

function premiere(valeur: string | string[] | undefined): string | undefined {
  return Array.isArray(valeur) ? valeur[0] : valeur;
}

/** Le type d'onglet demandé dans l'adresse (`?type=usine`) ; l'atelier par défaut. */
export function typeAffiche(valeur: string | string[] | undefined): TypeLocal {
  const v = premiere(valeur);
  return TYPES_LOCAUX.find((t) => t === v) ?? "atelier";
}

/** La ville demandée dans l'adresse (`?ville=grande`) ; la petite par défaut. */
export function villeAffichee(valeur: string | string[] | undefined): VilleAffichee {
  return premiere(valeur) === "grande" ? "grande" : "petite";
}

/** Le type d'onglet d'une catégorie du catalogue (null : pas proposé dans l'écran). */
export function typeDeCategorie(categorie: CategorieBatiment): TypeLocal | null {
  if (categorie === "boutique") return "magasin";
  if (categorie === "atelier" || categorie === "usine" || categorie === "bureau") return categorie;
  return null;
}

/** L'adresse d'un onglet. Le magasin n'a qu'une ville : pas de paramètre `ville`. */
export function lienLocaux(type: TypeLocal, ville: VilleAffichee): string {
  return type === "magasin" ? "/locaux?type=magasin" : `/locaux?type=${type}&ville=${ville}`;
}

const avecEspaces = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** Ce que permet un local du catalogue, prêt à afficher : [libellé, valeur]. Une ligne à zéro n'est pas montrée. */
export function capacitesAffichees(b: TypeBatiment): Array<[string, string]> {
  const lignes: Array<[string, string]> = [];
  if (b.postes_max > 0) lignes.push(["Postes de production (au plus)", String(b.postes_max)]);
  if (b.capacite_stock_pieces > 0) lignes.push(["Stock de pièces finies", `${avecEspaces(b.capacite_stock_pieces)} pièces`]);
  if (b.places_bureau > 0) lignes.push(["Places de bureau", String(b.places_bureau)]);
  if (b.bonus_cadence_ratio > 0) lignes.push(["Cadence de production", `+${Math.round(b.bonus_cadence_ratio * 100)} %`]);
  if (b.effet.type === "point_de_vente") lignes.push(["Passants par jour", avecEspaces(b.effet.passants_par_jour)]);
  return lignes;
}

export type LocalMinimal = { readonly id: string; readonly mode_detention?: string | null };

/** Paramètre d'adresse posé après une signature (`/locaux?signe=bail`) : la page affiche le message en haut. */
export const PARAM_SIGNATURE = "signe";

const MESSAGES_SIGNATURE: Readonly<Record<string, string>> = {
  bail: "Bail signé : ton atelier est prêt. Il apparaît ci-dessous et dans le village ; embauche maintenant tes artisans, un par poste.",
  achat: "Local acheté : tu es propriétaire. Il apparaît ci-dessous et dans le village ; embauche maintenant tes artisans, un par poste.",
};

const MESSAGES_SIGNATURE_PAR_TYPE: Readonly<Record<string, Partial<Record<TypeLocal, string>>>> = {
  bail: {
    usine: "Bail signé : ton usine est prête. Elle apparaît ci-dessous et dans le village ; embauche maintenant tes artisans, un par poste.",
    bureau: "Bail signé : ton bureau est prêt. Il apparaît ci-dessous et dans le village ; ton encadrement y trouve sa place, tu peux recruter des cadres.",
  },
  achat: {
    usine: "Local acheté : ton usine t'appartient. Elle apparaît ci-dessous et dans le village ; embauche maintenant tes artisans, un par poste.",
    bureau: "Local acheté : ton bureau t'appartient. Il apparaît ci-dessous et dans le village ; ton encadrement y trouve sa place, tu peux recruter des cadres.",
  },
};

/** Message de réussite à montrer en haut de la page Locaux, ou null. Le type précise le texte. */
export function messageSignature(valeur: string | string[] | undefined, type?: string | string[] | undefined): string | null {
  const v = premiere(valeur);
  if (v === undefined || !MESSAGES_SIGNATURE[v]) return null;
  const t = premiere(type);
  const propre = TYPES_LOCAUX.find((x) => x === t);
  return (propre && MESSAGES_SIGNATURE_PAR_TYPE[v]?.[propre]) || MESSAGES_SIGNATURE[v]!;
}

export type LocalVise =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly code: "aucun_local" | "local_a_preciser"; readonly message: string };

/**
 * Le local visé par une action sur un bail (congé) : celui demandé, s'il appartient à la société ;
 * sans précision, le seul local loué (refus s'il y en a plusieurs).
 */
export function localVise(locaux: readonly LocalMinimal[], workshopId?: string): LocalVise {
  if (workshopId !== undefined) {
    return locaux.some((l) => l.id === workshopId)
      ? { ok: true, id: workshopId }
      : { ok: false, code: "aucun_local", message: "Ce local n'est pas à vous." };
  }
  const loues = locaux.filter((l) => (l.mode_detention ?? "bail") === "bail");
  if (loues.length === 0) return { ok: false, code: "aucun_local", message: "Vous n'avez aucun local loué." };
  if (loues.length > 1) {
    return { ok: false, code: "local_a_preciser", message: "Vous avez plusieurs locaux : précisez lequel quitter." };
  }
  return { ok: true, id: loues[0]!.id };
}

/** Le local affiché par un écran (paramètre ?local=<id>) : celui demandé s'il existe, sinon le plus ancien. */
export function localAffiche<T extends LocalMinimal>(locaux: readonly T[], demande?: string | null): T | null {
  return locaux.find((l) => l.id === demande) ?? locaux[0] ?? null;
}

/**
 * Salariés montrés dans un local de l'atelier 3D (dessin seulement : le moteur compte les postes
 * de tous les locaux ensemble). Les artisans remplissent les postes local par local, dans l'ordre
 * des locaux et de leur embauche ; les artisans sans poste et l'encadrement restent dans le premier.
 */
export function salariesDuLocal<T extends { readonly poste: string }>(
  salaries: readonly T[],
  postesParLocal: readonly number[],
  indexLocal: number,
): T[] {
  const artisans = salaries.filter((s) => s.poste === "artisan");
  const autres = salaries.filter((s) => s.poste !== "artisan");
  const debut = postesParLocal.slice(0, indexLocal).reduce((s, n) => s + n, 0);
  const total = postesParLocal.reduce((s, n) => s + n, 0);
  const auPoste = artisans.slice(debut, debut + (postesParLocal[indexLocal] ?? 0));
  return indexLocal === 0 ? [...auPoste, ...artisans.slice(total), ...autres] : auPoste;
}

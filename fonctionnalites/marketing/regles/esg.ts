import type { Parametres } from "@kapital/content";
import { centimes, type Centimes } from "../../../noyau/regles/types/primitifs.js";

// Ticket « Score ESG » (carte vierge, validé le 8 déc. 2026) : la note de la marque sur
// l'environnement (E), le social (S) et la gouvernance (G), de 0 à 100, calculée à partir de ce
// que l'entreprise a vraiment acheté et fait fabriquer. On ne peut pas l'acheter directement.
// En V1 (réponse de Mathieu) : une note E et S par pays en attendant une vraie note par
// fournisseur dans Production, et G se limite aux scandales. Fonctions pures, chiffres dans les
// paramètres (esg_*).

/** Un achat ou une fabrication des derniers mois. */
export type AchatEsg = {
  /** Matière achetée à un fournisseur, façon payée à un façonnier, ou pièces cousues dans son atelier. */
  readonly nature: "matiere" | "facon" | "atelier";
  /** Pays du fournisseur ou du façonnier (« France » pour l'atelier). */
  readonly pays: string;
  /** Montant payé (0 pour l'atelier : la matière est déjà comptée à l'achat). */
  readonly montant: Centimes;
  /** Pièces cousues (0 pour une matière). */
  readonly pieces: number;
};

export type NotePays = { readonly e: number; readonly s: number };

export type ReglesEsg = {
  readonly pays: Readonly<Record<string, NotePays>>;
  readonly defaut: NotePays;
  readonly poidsE: number;
  readonly poidsS: number;
  readonly poidsG: number;
  readonly malusScandale: number;
  readonly fenetreMois: number;
};

export type ScoreEsg = {
  readonly e: number;
  readonly s: number;
  readonly g: number;
  readonly total: number;
  /** Ce qui tire la note vers le bas, du plus lourd au plus léger (phrases pour le joueur). */
  readonly causes: readonly string[];
};

/** Clé de paramètre d'un pays : minuscules, sans accent ni espace. */
export function clePays(pays: string): string {
  return pays
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function reglesEsgDepuisParametres(params: Parametres): ReglesEsg {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  const pays: Record<string, NotePays> = {};
  for (const cle of Object.keys(params)) {
    const m = /^esg_pays_(.+)_e$/.exec(cle);
    if (!m || m[1] === "defaut") continue;
    pays[m[1]!] = { e: lire(cle), s: lire(`esg_pays_${m[1]}_s`) };
  }
  return {
    pays,
    defaut: { e: lire("esg_pays_defaut_e"), s: lire("esg_pays_defaut_s") },
    poidsE: lire("esg_poids_e"),
    poidsS: lire("esg_poids_s"),
    poidsG: lire("esg_poids_g"),
    malusScandale: lire("esg_malus_scandale"),
    fenetreMois: lire("esg_fenetre_mois"),
  };
}

export function notePays(pays: string, r: ReglesEsg): NotePays {
  return r.pays[clePays(pays)] ?? r.defaut;
}

function moyennePonderee(lignes: readonly { note: number; poids: number }[]): number | null {
  const total = lignes.reduce((s, l) => s + l.poids, 0);
  if (total <= 0) return null;
  return lignes.reduce((s, l) => s + l.note * l.poids, 0) / total;
}

const arrondi = (x: number) => Math.round(x * 10) / 10;

/**
 * Score ESG des derniers mois, ou null tant que la marque n'a rien acheté ni fabriqué.
 * - E : pays des matières et des façons, pondérés par les montants payés (là où le tissu est fait
 *   et d'où il voyage).
 * - S : pays où les pièces sont cousues (atelier propre = France), pondérés par le nombre de
 *   pièces ; sans pièce cousue, les mêmes achats que E.
 * - G : 100, moins un malus par scandale des derniers mois.
 */
export function scoreEsg(achats: readonly AchatEsg[], scandales: number, r: ReglesEsg): ScoreEsg | null {
  const parMontant = achats.filter((a) => a.montant > 0);
  const parPieces = achats.filter((a) => a.nature !== "matiere" && a.pieces > 0);
  const e = moyennePonderee(parMontant.map((a) => ({ note: notePays(a.pays, r).e, poids: a.montant })));
  if (e === null && parPieces.length === 0) return null;
  const s =
    parPieces.length > 0
      ? moyennePonderee(parPieces.map((a) => ({ note: notePays(a.pays, r).s, poids: a.pieces })))!
      : moyennePonderee(parMontant.map((a) => ({ note: notePays(a.pays, r).s, poids: a.montant })))!;
  const eFinal = e ?? s;
  const g = Math.max(0, 100 - Math.max(0, scandales) * r.malusScandale);
  const somme = r.poidsE + r.poidsS + r.poidsG;
  const total = somme > 0 ? (eFinal * r.poidsE + s * r.poidsS + g * r.poidsG) / somme : 0;
  return { e: arrondi(eFinal), s: arrondi(s), g: arrondi(g), total: arrondi(total), causes: causesEsg(achats, scandales, r) };
}

/** Les pays qui tirent la note vers le bas, avec leur part des achats. */
function causesEsg(achats: readonly AchatEsg[], scandales: number, r: ReglesEsg): string[] {
  const montantTotal = achats.reduce((s, a) => s + a.montant, 0);
  const piecesTotal = achats.filter((a) => a.nature !== "matiere").reduce((s, a) => s + a.pieces, 0);
  const parPays = new Map<string, { montant: number; pieces: number }>();
  for (const a of achats) {
    const x = parPays.get(a.pays) ?? { montant: 0, pieces: 0 };
    parPays.set(a.pays, { montant: x.montant + a.montant, pieces: x.pieces + (a.nature !== "matiere" ? a.pieces : 0) });
  }
  const moyenne = (r.defaut.e + r.defaut.s) / 2;
  const causes = [...parPays.entries()]
    .map(([pays, x]) => {
      const n = notePays(pays, r);
      const note = (n.e + n.s) / 2;
      const part = Math.max(montantTotal > 0 ? x.montant / montantTotal : 0, piecesTotal > 0 ? x.pieces / piecesTotal : 0);
      return { pays, note, part, n };
    })
    .filter((c) => c.note <= moyenne && c.part > 0)
    .sort((a, b) => (100 - b.note) * b.part - (100 - a.note) * a.part)
    .map(
      (c) =>
        `${c.pays} : ${Math.round(c.part * 100)} % de tes achats, note environnement ${c.n.e} et sociale ${c.n.s} sur 100.`,
    );
  if (scandales > 0) {
    causes.push(`${scandales} scandale${scandales > 1 ? "s" : ""} ces derniers mois : −${scandales * r.malusScandale} en gouvernance.`);
  }
  return causes;
}

/** Lignes de commande telles que la base les rend, avant conversion. */
export type LigneAchatMatiere = {
  readonly quantite: number | string;
  readonly prix_unitaire_centimes: number | string;
  readonly pays: string | null;
};
export type LigneFabrication = {
  readonly quantite: number | string;
  readonly lieu_type: string;
  readonly prix_facon_par_piece_centimes: number | string | null;
  readonly pays: string | null;
};

/** Convertit les commandes lues en base (matières et fabrications) en achats pour le score. */
export function achatsEsgDepuisLignes(
  matieres: readonly LigneAchatMatiere[],
  fabrications: readonly LigneFabrication[],
): AchatEsg[] {
  const achats: AchatEsg[] = [];
  for (const m of matieres) {
    const montant = Math.round(Number(m.quantite) * Number(m.prix_unitaire_centimes));
    if (montant > 0) achats.push({ nature: "matiere", pays: m.pays ?? "?", montant: centimes(montant), pieces: 0 });
  }
  for (const f of fabrications) {
    const pieces = Number(f.quantite);
    if (!(pieces > 0)) continue;
    if (f.lieu_type === "atelier") {
      achats.push({ nature: "atelier", pays: "France", montant: centimes(0), pieces });
    } else {
      const montant = Math.round(pieces * Number(f.prix_facon_par_piece_centimes ?? 0));
      achats.push({ nature: "facon", pays: f.pays ?? "?", montant: centimes(montant), pieces });
    }
  }
  return achats;
}

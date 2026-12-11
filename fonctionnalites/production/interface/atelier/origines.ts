// Ticket « Production mixte » (validé par Mathieu le 11 décembre 2026) : d'où viennent les pièces
// d'un produit (atelier, façonniers, grossiste, série de lancement), à quel coût, et quelle marge
// chacune laisse. Lecture du grand livre : chaque entrée en stock de produits finis est un débit
// du compte 35, dont l'identifiant d'écriture dit l'origine. Calcul d'affichage seulement.

export type LigneGrandLivre = {
  readonly ecriture_id: string;
  readonly libelle: string;
  readonly compte: string;
  readonly sens: "debit" | "credit";
  readonly montant_centimes: number;
};

export type Origine = {
  /** Clé stable : « atelier », « serie_lancement » ou l'identifiant du façonnier. */
  readonly cle: string;
  readonly nom: string;
  readonly pieces: number;
  /** Valeur entrée en stock (centimes). */
  readonly valeur: number;
  /** Coût de revient moyen d'une pièce de cette origine (centimes, arrondi). */
  readonly coutParPiece: number;
};

type Lu = { produit: string; pieces: number; cle: string; nom: string };

/** Ordres de façonnage connus : identifiant de l'ordre → façonnier. */
export type OrdresConnus = ReadonlyMap<string, { readonly faconnierId: string; readonly nom: string }>;

function lireEcriture(id: string, libelle: string, ordres: OrdresConnus): Lu | null {
  if (id.startsWith("production_atelier_")) {
    const m = /^Production atelier (\S+) ×(\d+)/.exec(libelle);
    return m ? { produit: m[1]!, pieces: Number(m[2]), cle: "atelier", nom: "Ton atelier" } : null;
  }
  if (id.startsWith("livraison_fac_")) {
    const m = /^Livraison façonnier (\S+) ×(\d+)/.exec(libelle);
    if (!m) return null;
    // livraison_fac_<mois>_<id de l'ordre>
    const idOrdre = id.replace(/^livraison_fac_\d+_/, "");
    const ordre = ordres.get(idOrdre);
    return {
      produit: m[1]!,
      pieces: Number(m[2]),
      cle: ordre?.faconnierId ?? "faconnier",
      nom: ordre?.nom ?? "Façonnier",
    };
  }
  if (id.startsWith("serie_lancement_")) {
    const m = /^Série de lancement : (\d+) (\S+)/.exec(libelle);
    return m ? { produit: m[2]!, pieces: Number(m[1]), cle: "serie_lancement", nom: "Série de lancement" } : null;
  }
  return null;
}

/** Pièces entrées en stock, par produit puis par origine (les plus nombreuses d'abord). */
export function originesParProduit(lignes: readonly LigneGrandLivre[], ordres: OrdresConnus): Map<string, Origine[]> {
  // Une écriture peut porter plusieurs lignes : on additionne ses débits du 35, et on ne compte
  // ses pièces qu'une fois.
  const parEcriture = new Map<string, { lu: Lu; valeur: number }>();
  for (const l of lignes) {
    if (l.compte !== "35" || l.sens !== "debit") continue;
    const deja = parEcriture.get(l.ecriture_id);
    if (deja) {
      deja.valeur += Number(l.montant_centimes);
      continue;
    }
    const lu = lireEcriture(l.ecriture_id, l.libelle, ordres);
    if (!lu || !(lu.pieces > 0)) continue;
    parEcriture.set(l.ecriture_id, { lu, valeur: Number(l.montant_centimes) });
  }
  const cumul = new Map<string, Map<string, { nom: string; pieces: number; valeur: number }>>();
  for (const { lu, valeur } of parEcriture.values()) {
    const parOrigine = cumul.get(lu.produit) ?? new Map();
    const o = parOrigine.get(lu.cle) ?? { nom: lu.nom, pieces: 0, valeur: 0 };
    o.pieces += lu.pieces;
    o.valeur += valeur;
    parOrigine.set(lu.cle, o);
    cumul.set(lu.produit, parOrigine);
  }
  const resultat = new Map<string, Origine[]>();
  for (const [produit, parOrigine] of cumul) {
    resultat.set(
      produit,
      [...parOrigine.entries()]
        .map(([cle, o]) => ({ cle, nom: o.nom, pieces: o.pieces, valeur: o.valeur, coutParPiece: Math.round(o.valeur / o.pieces) }))
        .sort((a, b) => b.pieces - a.pieces || a.nom.localeCompare(b.nom)),
    );
  }
  return resultat;
}

/** Coût moyen pondéré d'une pièce du stock actuel (centimes), ou null si le stock est vide. */
export function coutMoyenPondere(quantite: number, valeurTotale: number): number | null {
  return quantite > 0 ? Math.round(valeurTotale / quantite) : null;
}

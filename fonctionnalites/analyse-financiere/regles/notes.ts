// Notes saisies à la main pour une société : multiples des concurrents, opérations des
// dirigeants, chiffres lus dans le texte du DEU (avec leur page). Fonctions pures.
// Rien ici n'est calculé par l'IA : tout vient de la saisie de l'utilisateur.

export type Concurrent = {
  readonly nom: string;
  /** PER et VE/EBIT du concurrent (multiples, ex. 22,5), saisis à la main. */
  readonly per?: number;
  readonly veSurEbit?: number;
  readonly date: string; // AAAA-MM-JJ : date de la saisie ou de la source
};

export type OperationDirigeant = {
  readonly date: string; // AAAA-MM-JJ
  readonly nom: string;
  readonly sens: "achat" | "vente";
  /** Montant en centimes d'euro, si connu. */
  readonly montantCentimes?: number;
  readonly note?: string;
};

export type ChiffreTexte = { readonly valeur: number; readonly page: number; readonly exercice: number };

export type NotesSociete = {
  readonly concurrents: ReadonlyArray<Concurrent>;
  readonly dirigeants: ReadonlyArray<OperationDirigeant>;
  /** Part du premier client dans le chiffre d'affaires (0,12 = 12 %), lue dans le DEU. */
  readonly chiffresTexte: { readonly partPremierClient?: ChiffreTexte };
};

export const NOTES_VIDES: NotesSociete = { concurrents: [], dirigeants: [], chiffresTexte: {} };

export function mediane(valeurs: ReadonlyArray<number>): number | null {
  const v = valeurs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

export type MultiplesSecteur = {
  readonly per: { readonly mediane: number; readonly nombre: number } | null;
  readonly veSurEbit: { readonly mediane: number; readonly nombre: number } | null;
};

/** Médiane des multiples saisis pour les concurrents (seuls les multiples positifs comptent). */
export function multiplesSecteur(concurrents: ReadonlyArray<Concurrent>): MultiplesSecteur {
  const resume = (cle: "per" | "veSurEbit") => {
    const v = concurrents.map((c) => c[cle]).filter((x): x is number => x !== undefined && x > 0);
    const m = mediane(v);
    return m === null ? null : { mediane: m, nombre: v.length };
  };
  return { per: resume("per"), veSurEbit: resume("veSurEbit") };
}

/** Écart relatif de la société à la médiane du secteur (+0,2 = 20 % plus cher). Null si donnée absente ou non positive. */
export function ecartAuSecteur(valeur: number | null | undefined, medianeSecteur: number | null | undefined): number | null {
  if (valeur === null || valeur === undefined || medianeSecteur === null || medianeSecteur === undefined) return null;
  if (!(valeur > 0) || !(medianeSecteur > 0)) return null;
  return valeur / medianeSecteur - 1;
}

/** Résumé des opérations de dirigeants sur une période : nombre et montants connus (jamais de conclusion). */
export function resumeDirigeants(
  ops: ReadonlyArray<OperationDirigeant>,
  depuis: string,
): { achats: number; ventes: number; montantAchatsCentimes: number; montantVentesCentimes: number; montantsManquants: number } {
  const r = { achats: 0, ventes: 0, montantAchatsCentimes: 0, montantVentesCentimes: 0, montantsManquants: 0 };
  for (const o of ops) {
    if (o.date < depuis) continue;
    if (o.sens === "achat") { r.achats++; r.montantAchatsCentimes += o.montantCentimes ?? 0; } else { r.ventes++; r.montantVentesCentimes += o.montantCentimes ?? 0; }
    if (o.montantCentimes === undefined) r.montantsManquants++;
  }
  return r;
}

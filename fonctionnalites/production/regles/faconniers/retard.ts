// Ticket « Liste des producteurs » (validé le 14 décembre 2026) : un producteur peut livrer en
// retard. Sa fiabilité est la probabilité de livrer à l'heure ; sinon la livraison prend la moitié
// de temps en plus. Le tirage vient d'une graine fournie (jamais de Math.random dans le moteur) :
// la même commande donne toujours le même résultat.

/** Retard : le délai est multiplié par ce facteur quand le producteur est en retard. */
export const FACTEUR_RETARD = 1.5;

/** Nombre entre 0 (inclus) et 1 (exclu) tiré d'une graine texte (fonction de hachage FNV-1a). */
export function nombreDeGraine(graine: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < graine.length; i++) {
    h ^= graine.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Un dernier mélange pour étaler les graines proches.
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

export type ResultatRetard = {
  readonly enRetard: boolean;
  /** Délai réellement appliqué, en heures. */
  readonly delaiHeures: number;
};

/** Délai effectif d'une commande : à l'heure avec la probabilité `fiabilite`, sinon en retard. */
export function delaiAvecRetard(delaiHeures: number, fiabilite: number, graine: string): ResultatRetard {
  if (!Number.isFinite(delaiHeures) || delaiHeures < 0) {
    throw new Error(`Délai invalide : ${delaiHeures} h.`);
  }
  const f = Math.min(1, Math.max(0, fiabilite));
  const enRetard = nombreDeGraine(graine) >= f;
  return { enRetard, delaiHeures: enRetard ? delaiHeures * FACTEUR_RETARD : delaiHeures };
}

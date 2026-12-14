// Tri des pages d'un DEU avant l'envoi à l'IA : on ne garde que les pages qui parlent du
// modèle économique, de la stratégie, des risques et des concurrents. Cela borne le coût.
// Fonction pure : elle reçoit le texte de chaque page (extrait sans IA) et son vrai numéro.

export type PageTexte = { readonly numero: number; readonly texte: string };

const MOTS_CLES: ReadonlyArray<RegExp> = [
  /mod[eè]le [ée]conomique/gi,
  /strat[ée]gie/gi,
  /facteurs? de risques?/gi,
  /\brisques?\b/gi,
  /concurren/gi,
  /pr[ée]sentation du groupe/gi,
  /activit[ée]s? du groupe/gi,
  /positionnement/gi,
  /part de march[ée]/gi,
];

export function noterPage(texte: string): number {
  let note = 0;
  for (const re of MOTS_CLES) note += (texte.match(re) ?? []).length;
  return note;
}

/** Les `max` pages les mieux notées (note > 0), renvoyées dans l'ordre du document. */
export function choisirPages(pages: ReadonlyArray<PageTexte>, max: number): PageTexte[] {
  return pages
    .map((p) => ({ p, note: noterPage(p.texte) }))
    .filter((x) => x.note > 0)
    .sort((a, b) => b.note - a.note || a.p.numero - b.p.numero)
    .slice(0, Math.max(0, max))
    .map((x) => x.p)
    .sort((a, b) => a.numero - b.numero);
}

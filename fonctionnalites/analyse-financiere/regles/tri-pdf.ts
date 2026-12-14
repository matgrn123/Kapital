// Tri des pages d'un DEU avant l'envoi à l'IA : on ne garde que les pages qui parlent du
// modèle économique, de la stratégie, des risques, des concurrents, de la concentration clients, de la gouvernance, des litiges, des objectifs et de la répartition de l'activité. Cela borne le coût.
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
  /principaux? clients?|d[ée]pendance (?:vis-à-vis|à l'égard)|concentration (?:de la clientèle|clients)/gi,
  /gouvernance|droits? de vote|actionnaire de contr[ôo]le|r[ée]mun[ée]ration des dirigeants/gi,
  /litiges?|contentieux|engagements? hors bilan|changement de contr[ôo]le/gi,
  /objectifs? (?:financiers?|202\d|2030)|perspectives/gi,
  /[ée]ch[ée]ancier|taux variable|covenants?|maturit[ée] de la dette|lignes? de cr[ée]dit/gi,
  /r[ée]partition (?:g[ée]ographique|par zone|du chiffre d'affaires)/gi,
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

import type { PageTexte } from "./tri-pdf";

// DEU au format HTML (xHTML) : le fichier n'a pas de pages comme un PDF. On le découpe aux
// sauts de page CSS quand il en a ; sinon en sections de taille bornée. Le numéro cité par
// l'IA est alors le numéro de section (ou de page CSS), à retrouver dans le fichier.
// Fonction pure : elle reçoit le texte du fichier.

const TAILLE_MAX_SECTION = 4500;
const SAUT = /(?:page-break-(?:before|after)|break-(?:before|after))\s*:\s*(?:always|page|left|right)/gi;

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decoder(t: string): string {
  return t
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, nom: string) => ENTITES[nom.toLowerCase()] ?? m)
    .replace(/ /g, " ");
}

function nettoyer(fragment: string): string {
  return decoder(
    fragment
      .replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|tr|li|h[1-6]|table|section)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Coupe un long texte en morceaux d'au plus `max` caractères, sur des fins de ligne ou d'espace. */
function decouper(texte: string, max: number): string[] {
  const morceaux: string[] = [];
  let reste = texte;
  while (reste.length > max) {
    let coupe = reste.lastIndexOf("\n", max);
    if (coupe < max / 2) coupe = reste.lastIndexOf(" ", max);
    if (coupe <= 0) coupe = max;
    morceaux.push(reste.slice(0, coupe).trim());
    reste = reste.slice(coupe).trim();
  }
  if (reste) morceaux.push(reste);
  return morceaux;
}

export function htmlVersPages(html: string): PageTexte[] {
  // Les sauts de page sont repérés dans le HTML brut, avant de retirer les balises.
  const brut = html.replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, " ");
  const parties = brut.split(new RegExp(`(?=<[^>]*${SAUT.source}[^>]*>)`, "i"));
  const textes = parties.map(nettoyer).filter((t) => t.length > 0);
  const sections = textes.flatMap((t) => decouper(t, TAILLE_MAX_SECTION));
  return sections.map((texte, i) => ({ numero: i + 1, texte }));
}

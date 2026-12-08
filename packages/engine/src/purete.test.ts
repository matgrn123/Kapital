import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Les règles du jeu (dossiers regles/) sont des fonctions pures : elles ne parlent ni à
// la base, ni au réseau, ni à l'écran, et ne tirent jamais le hasard ou l'heure elles-mêmes.
// Ce garde-fou vérifie qu'aucun fichier rangé dans un dossier regles/ n'enfreint la règle,
// quelle que soit la fonctionnalité qui l'a ajouté.
const racine = new URL("../../../", import.meta.url);

function fichiersRegles(dossier: string, dansRegles = false, out: string[] = []): string[] {
  for (const e of readdirSync(new URL(dossier, racine), { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const chemin = `${dossier}${e.name}`;
    if (e.isDirectory()) fichiersRegles(`${chemin}/`, dansRegles || e.name === "regles", out);
    else if (dansRegles && /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(chemin);
  }
  return out;
}

const fichiers = ["noyau/", "fonctionnalites/", "batiments/"].flatMap((d) => fichiersRegles(d));
const sansCommentaires = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("pureté des règles du jeu", () => {
  it("trouve les règles dans noyau/ et fonctionnalites/", () => {
    expect(fichiers.length).toBeGreaterThan(50);
  });

  it.each(fichiers)("%s n'importe ni écran, ni serveur, ni base", (f) => {
    const code = readFileSync(new URL(f, racine), "utf8");
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]!);
    const interdits = imports.filter((i) =>
      /^(react|next|@supabase|@kapital\/server)(\/|$)/.test(i) || /\/(interface|serveur)\//.test(i),
    );
    expect(interdits).toEqual([]);
  });

  it.each(fichiers)("%s n'utilise ni Math.random ni Date.now", (f) => {
    const code = sansCommentaires(readFileSync(new URL(f, racine), "utf8"));
    expect(code).not.toMatch(/Math\.random\s*\(|Date\.now\s*\(/);
  });
});

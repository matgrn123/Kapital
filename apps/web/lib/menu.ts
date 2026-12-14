// Menu latéral du jeu. La partie « Gestion » suit le dossier Fonctionnalités de la
// carte vierge (décision du 8 décembre 2026) : une entrée par fonctionnalité, dans
// l'ordre de la carte. Une fonctionnalité qui a plusieurs écrans les déplie en sous-pages.

export type SousPage = { readonly href: string; readonly libelle: string };
export type LienMenu = {
  readonly href: string;
  readonly libelle: string;
  readonly icone: string;
  readonly sousPages?: ReadonlyArray<SousPage>;
  /** Autres adresses qui allument cette entrée (pages liées, sans place dans le menu). */
  readonly aussi?: ReadonlyArray<string>;
};
export type GroupeMenu = { readonly titre: string; readonly liens: ReadonlyArray<LienMenu> };

export const GROUPES_MENU: ReadonlyArray<GroupeMenu> = [
  {
    titre: "Monde",
    liens: [
      { href: "/vue-3d", libelle: "Le village", icone: "M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6" },
      { href: "/atelier-3d", libelle: "L'atelier", icone: "M4 20V9l5 3V9l5 3V6l6 3v11zM8 16h2M14 16h2" },
      { href: "/empire", libelle: "Mon empire", icone: "M3 21h18M4 21V11l4-3 4 3v10M12 21V7l4-3 4 3v14M7 14h2M15 11h2M15 15h2" },
    ],
  },
  {
    titre: "Pilotage",
    liens: [
      { href: "/jeu", libelle: "Tableau de bord", icone: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
      { href: "/journal", libelle: "Journal", icone: "M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9M10.3 20.5a2 2 0 0 0 3.4 0" },
      { href: "/calendrier", libelle: "Calendrier", icone: "M4 6h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2" },
      {
        href: "/missions",
        libelle: "Missions et classement",
        icone: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4",
        aussi: ["/classement", "/societes/"],
      },
      { href: "/indicateurs", libelle: "Indicateurs", icone: "M3 17l6-6 4 4 8-8M15 7h6v6" },
      { href: "/finances", libelle: "Finances", icone: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7" },
      { href: "/marche", libelle: "Marché", icone: "M3 3v18h18M7 14l3-3 3 3 5-6" },
    ],
  },
  {
    titre: "Gestion",
    liens: [
      { href: "/salaries", libelle: "Salariés", icone: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" },
      { href: "/banque", libelle: "Banque", icone: "M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18" },
      { href: "/marketing", libelle: "Marketing", icone: "M3 11v2l13 5V6zM16 9a3 3 0 0 1 0 6M6 14l1 5h3l-1-4" },
      {
        href: "/atelier",
        libelle: "Production",
        icone: "M3 7h18v4H3zM5 11v9h14v-9M9 15h6",
        sousPages: [
          { href: "/atelier", libelle: "Fabrication" },
          { href: "/achats", libelle: "Achats de matières" },
        ],
      },
      { href: "/locaux", libelle: "Locaux", icone: "M3 21V9l9-6 9 6v12zM9 21v-7h6v7" },
      {
        href: "/stock",
        libelle: "Stock et ventes",
        icone: "M3 21V8l9-5 9 5v13M3 21h18M7 21v-8h10v8M7 17h10",
        sousPages: [
          { href: "/stock", libelle: "Stock" },
          { href: "/produits", libelle: "Prix de vente" },
          { href: "/magasin", libelle: "Magasin physique" },
        ],
      },
      { href: "/societe", libelle: "Société", icone: "M4 21V5l8-3 8 3v16M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4" },
    ],
  },
  {
    titre: "Marchés",
    liens: [
      // Outil séparé du jeu : vraies sociétés cotées (fonctionnalites/analyse-financiere).
      { href: "/analyse-financiere", libelle: "Analyse financière", icone: "M3 3v18h18M7 15l4-4 3 3 5-6" },
    ],
  },
];

const correspond = (adresse: string, chemin: string) =>
  adresse.endsWith("/") ? chemin.startsWith(adresse) : chemin === adresse;

/** L'entrée est allumée sur sa page, ses sous-pages et ses pages liées. */
export function lienActif(lien: LienMenu, chemin: string): boolean {
  return [lien.href, ...(lien.sousPages ?? []).map((s) => s.href), ...(lien.aussi ?? [])].some((a) => correspond(a, chemin));
}

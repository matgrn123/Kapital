// Paramètres de l'analyse financière (outil séparé du jeu : ce n'est PAS parametres-v1.json).
// Chaque valeur porte son unité, sa source et sa date. Aucun chiffre en dur ailleurs.

export const PARAMETRES_ANALYSE = {
  modele: { valeur: "claude-sonnet-5-5", unite: "identifiant", source: "Documentation Anthropic (modèles)", date: "2026-12-14" },
  prixEntreeParMillion: { valeur: 200, unite: "centimes USD / million de tokens", source: "Tarifs Anthropic, Sonnet 5.5 : 2 $", date: "2026-11-03" },
  prixSortieParMillion: { valeur: 1000, unite: "centimes USD / million de tokens", source: "Tarifs Anthropic, Sonnet 5.5 : 10 $", date: "2026-11-03" },
  prixCacheLectureParMillion: { valeur: 10, unite: "centimes USD / million de tokens", source: "Tarifs Anthropic, Sonnet 5.5 : 0,10 $", date: "2026-11-03" },
  plafondMensuelDefaut: { valeur: 10000, unite: "centimes USD", source: "Budget fixé par Mathieu : 100 $ par mois", date: "2026-12-14" },
  pagesMaxEnvoyees: { valeur: 90, unite: "pages", source: "Choix de conception : borne le coût d'un DEU (~1 500 à 3 000 tokens par page)", date: "2026-12-14" },
  tokensParPageEstimes: { valeur: 3000, unite: "tokens / page", source: "Estimation prudente pour l'avant-lancement ; le coût réel vient de usage", date: "2026-12-14" },
  tokensSortieMax: { valeur: 12000, unite: "tokens", source: "Choix de conception : borne la réponse JSON", date: "2026-12-14" },
} as const;

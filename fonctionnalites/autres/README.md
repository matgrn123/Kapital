# Autres

tableau-de-bord/ (tableau de bord, indicateurs, finances, calendrier), actualites/ (journal), missions-classement/ (missions, classement, fiche d'une société), marche/ (écran du marché ; le marché simulé lui-même est dans noyau/regles/marche).

- Dans le menu du jeu : Tableau de bord, Journal, Calendrier, Missions et classement, Indicateurs, Finances, Marché
- Responsable : à définir
- `regles/` : les calculs (fonction pure, montants en centimes, chiffres lus dans les paramètres). Testés avec Vitest.
- `serveur/` : vérifie les demandes du joueur et enregistre dans Supabase. `serveur/api/` : une action du site par fichier.
- `interface/` : les écrans et leurs composants.

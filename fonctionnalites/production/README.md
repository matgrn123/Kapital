# Production

Achats de matières, atelier, façonniers, lancement des lots, ajout de produits.

- Dans le menu du jeu : Production, Achats
- Responsable : Skander (skanderamor22-a11y)
- `regles/` : les calculs (fonction pure, montants en centimes, chiffres lus dans les paramètres). Testés avec Vitest.
- `serveur/` : vérifie les demandes du joueur et enregistre dans Supabase. `serveur/api/` : une action du site par fichier.
- `interface/` : les écrans et leurs composants.

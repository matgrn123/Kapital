# Analyse financière

Outil SÉPARÉ du jeu : il traite de vraies sociétés cotées (DEU, ESEF, cours saisis à la main). Il n'importe rien de `@kapital/engine` et n'y écrit rien.

- Dans le menu : Analyse financière (groupe « Marchés »)
- Responsable : Mathieu (matgrn123)
- `regles/` : calculs purs et testés (parseur ESEF, ratios, valorisation, DCF, grille). Montants en centimes.
- `serveur/` : client Claude (clé `ANTHROPIC_API_KEY`, côté serveur seulement), budget, accès Supabase. `serveur/api/` : une action par fichier.
- `interface/` : les écrans.
- Chiffres : toujours lus dans le fichier ESEF ou saisis à la main, jamais extraits par IA du PDF. L'IA ne lit que le texte (modèle économique, stratégie, risques, concurrents).

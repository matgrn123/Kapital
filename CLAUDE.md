# Kapital — instructions pour Claude Code

Kapital est un jeu de gestion d'entreprise multijoueur, éducatif, en français.
Version en cours : V1, module Entrepreneur textile (étapes 0 à 2, puis une tranche boutique en fin de V1).

## Documents de référence (à lire avant tout ticket)

- `docs/cahier-des-charges-v1.md` : ce qu'il faut construire, et la liste des tickets (section 13).
- `docs/referentiel-couts.md` : les valeurs de départ du moteur (coûts, temps, salaires).
- `docs/batiments-3d-groupe.md` : bâtiments, 3D, aménagement, groupe (holdings, LBO, procédures collectives), et les arbitrages faits.
- `docs/plan-architecture-entreprise.md` : étapes de croissance du joueur, systèmes du moteur, types partagés, détail des tickets TP et AE.

En cas de contradiction, le cahier des charges l'emporte.

## Au-delà de la V1 (décision du 9 décembre 2026)

La limite « V1 » n'est plus un frein. Quand un associé demande une fonctionnalité qui dépasse le cahier des charges V1, Claude la conçoit et la code (règles, base, interface), sans la renvoyer à plus tard. Les autres règles restent : tests d'abord, chiffres dans les paramètres, moteur pur, partie double, et accord de l'associé présent pour les règles du jeu.

## Méthode de travail

- Un ticket à la fois, dans l'ordre de la section 13 du cahier des charges. Les tickets 3D portent le préfixe 3D (3D-1 à 3D-9), ceux du temps le préfixe TP (TP-1 à TP-3), ceux de l'architecture de l'entreprise le préfixe AE (AE-1 à AE-11).
- Avant de coder : résumer le ticket, proposer un plan court, attendre mon accord. Exception : l'interface, voir « Autonomie sur l'interface ».
- Écrire les tests d'abord (Vitest), puis le code qui les fait passer.
- Un ticket est terminé quand son critère d'acceptation passe et que `npm test` est vert.
- Expliquer simplement ce qui a été fait : je ne suis pas développeur.
- Ne jamais committer de secret (`.env`, clés Supabase). La clé de service Supabase ne va jamais côté client.

## Travail à trois : chacun son dossier (décision du 8 décembre 2026)

Mathieu, Elsa et Skander codent en même temps, chacun dans sa fonctionnalité (exemple : Mathieu la banque, Skander la production, Elsa le marketing ; le responsable de chaque dossier est écrit dans son `README.md`).

- **Règle d'or : on n'écrit aucune ligne de code dans le dossier de fonctionnalité d'un autre.** Si on a besoin de quelque chose chez lui, on le lui demande ; on peut seulement utiliser ce que son dossier exporte déjà.
- **Fichiers partagés** : `noyau/`, `packages/content/parametres-v1.json`, `supabase/migrations/`, `packages/engine/src/index.ts`, `packages/server/src/index.ts`, `apps/web/lib/`, le menu (`apps/web/lib/menu.ts`) et `CLAUDE.md`. On n'y touche qu'en prévenant les deux autres, par une modification courte dans sa propre PR. Pour une migration, annoncer son numéro avant de la créer (deux migrations ne doivent jamais porter le même numéro).
- **Une petite branche par tâche**, partie de `main` à jour, fusionnée en 1 à 3 jours. Récupérer `main` (pull) chaque matin.
- **Pour Claude Code** : en début de session, demander qui code et sur quelle fonctionnalité si ce n'est pas dit, puis ne modifier que ce dossier (et `apps/web/app/` pour l'adresse d'une nouvelle page). Si la tâche exige de toucher le dossier d'un autre ou un fichier partagé, s'arrêter et le signaler au lieu de le faire.

## Autonomie sur l'interface (décision du 25 novembre 2026)

Claude a la main sur l'interface et le design du site (`apps/web`, écrans et composants), sans attendre d'accord préalable. La boucle :

1. Jouer : `/runcompany` (compte `robot-testeur`) pour relever ce qui casse, ce qui manque, ce qui est pénible.
2. Corriger par petits lots, chacun sur sa branche, tests compris.
3. Vérifier : le robot rejoue sur la prévisualisation Vercel de la branche.
4. Rendre compte : lien de prévisualisation + avant / après / pourquoi, en trois lignes. Mathieu regarde l'écran et fusionne lui-même.

Sans demander : bugs d'affichage, messages d'erreur, ergonomie et design des écrans, écrans manquants pour ce que le serveur sait déjà faire. Inspiration : les jeux de gestion (Les Sims, SimCity, Capitalism Lab) pour l'ergonomie et la lisibilité, sans copier leur apparence ni leurs éléments.

Toujours avec accord : règles du jeu, chiffres et comptabilité (tout dossier `regles/`, `packages/content`), schéma de la base (`supabase/migrations`), temps et administration, fusion dans `main`, toute fonctionnalité absente du cahier des charges (la proposer, ne pas la coder).

## Règles techniques

- TypeScript strict partout.
- Le moteur (tous les dossiers `regles/`, réunis par le paquet `@kapital/engine`) est une fonction pure : aucun accès réseau ni base de données, aucun `Math.random()` (utiliser la graine fournie), aucun `Date.now()`.
- Montants en centimes (entiers). Jamais de nombres à virgule pour l'argent.
- Aucun chiffre métier en dur dans le code : tout vient de `packages/content/parametres-v1.json`, chaque paramètre avec valeur, unité, source et date.
- Comptabilité en partie double : après chaque opération, actif = passif.
- Temps : une seule horloge pour tous, sans pause ni accéléré. Le ratio (1 jour réel = 1 mois de jeu) et le pas d'avance du monde (1 minute réelle) sont des paramètres ; salaires et loyers sont payés en fin de mois de jeu.

## Règles de rendu (village et atelier)

- Décision du 25 novembre 2026 : le village et l'atelier sont dessinés en **SVG isométrique**, d'après la maquette `docs/maquette/kapital-maquette-v2.html`, avec un rendu réaliste (textures, lumière par face, ombres douces), sans rotation de caméra. Moteur de rendu commun : `noyau/interface/iso`. Three.js et React Three Fiber ne sont plus utilisés pour ces écrans.
- Tout ce qui est dessiné a un effet économique, mais le dessin ne décide jamais d'un chiffre : il affiche l'état calculé par le moteur et envoie des demandes au serveur.
- La validation d'un plan d'aménagement est une fonction pure du moteur (`fonctionnalites/production/regles/atelier`), utilisée par le navigateur pour l'aperçu et réexécutée par le serveur avant enregistrement.
- Images, textures ou modèles externes : uniquement de sources à licence vérifiée (CC0), chacun inscrit dans `assets/LICENCES.md` ; ne committer que les fichiers utilisés, jamais les packs complets.
- Performance : fluide sur un portable récent ; réutiliser les motifs SVG (`<defs>`) plutôt que dupliquer, pas d'animation hors `prefers-reduced-motion`.

## Structure du dépôt

Le code est rangé par fonctionnalité, comme le dossier « Fonctionnalités » de la carte vierge (décision du 8 décembre 2026), pour que chacun travaille dans son dossier sans toucher à celui des autres.

```
fonctionnalites/       Une fonctionnalité du menu = un dossier
  banque/  salaries/  marketing/  production/  locaux/  stock-ventes/  societe/
  autres/              tableau-de-bord, actualites (journal), missions-classement, marche
    regles/            Les calculs (fonction pure, testée) : fait partie du moteur
    serveur/           Reçoit les demandes du joueur, vérifie, enregistre dans Supabase
      api/             Les actions appelées par le site (une par fichier)
    interface/         Les écrans et leurs composants
batiments/             Un bâtiment = un dossier (usine, village, siège, banque, urssaf, port, boutique)
noyau/                 Ce qui sert à tous : à modifier seulement après accord des trois
  regles/              Types, comptabilité en partie double, boucle du mois, marché simulé, PNJ, étapes
  serveur/             Avance du temps, stockage Supabase, administration, tests des migrations
  interface/           Dessin isométrique, composants communs (ui), aperçus, bandeaux partagés
apps/web/              L'enveloppe Next.js : adresses des pages (app/), menu, connexion, lib/ commune
packages/engine/       Le paquet @kapital/engine : réunit tous les dossiers regles/
packages/server/       Le paquet @kapital/server : réunit tous les dossiers serveur/
packages/content/      Paramètres, produits, missions, catalogues de bâtiments et modules
supabase/migrations/   Schéma de la base (une seule suite numérotée, partagée)
tools/sim/             Banc d'essai (simulation longue sans joueurs)
docs/                  Cahier des charges et référentiel
```

Règles de rangement :
- Une page de `apps/web/app/` ne contient qu'une ligne qui renvoie vers l'écran rangé dans `interface/`. Une route de `apps/web/app/api/` ne contient que sa configuration et renvoie vers `serveur/api/`. Next.js impose que les adresses restent dans `apps/web/app/`.
- Une nouvelle règle va dans le `regles/` de sa fonctionnalité et s'exporte par `packages/engine/src/index.ts`. Le test `packages/engine/src/purete.test.ts` refuse tout dossier `regles/` qui importe un écran, le serveur, Supabase, `Math.random()` ou `Date.now()`.
- Une fonctionnalité peut utiliser ce qu'une autre exporte, mais ne modifie pas son dossier sans prévenir son responsable (voir le README du dossier).

## Commandes

- `npm install` : installer
- `npm test` : lancer les tests
- `npm run typecheck` : vérifier les types

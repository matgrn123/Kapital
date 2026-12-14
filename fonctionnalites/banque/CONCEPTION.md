# Banque : conception d'ensemble (9 décembre 2026)

Document commun aux quatre chantiers de la banque, lancés en parallèle. Chaque chantier le lit en
entier avant de commencer, et s'y conforme. La liste des fonctionnalités voulues vient de la carte
vierge (dossier « Fonctionnalités / Gestion / Banque », 26 lignes).

## 1. Ce que doit ressentir le joueur

La banque n'est pas un formulaire : c'est un **conseiller qui négocie avec toi**. Le joueur doit
comprendre, en jouant, trois idées simples :

1. **On emprunte pour un besoin précis**, et le bon outil dépend du besoin (un local se finance
   sur 15 ans, un trou de trésorerie sur quelques mois). « Financer le long terme avec du long terme. »
2. **Le prix de l'argent dépend du risque que tu représentes.** Ta note (A à E) fixe le taux, les
   garanties exigées, et parfois le refus. Améliorer sa note est un objectif de jeu en soi.
3. **Une dette se pilote.** On la suit, on peut la rembourser plus tôt, demander un report ; si on
   ne paie plus, il y a des conséquences graduées et visibles (pénalités, note qui baisse,
   garanties appelées).

Principes d'interface, communs aux quatre onglets :

- **Une décision à la fois.** Chaque écran pose une question claire (« De combien ai-je besoin ? »,
  « Quelle offre choisir ? »). Les détails avancés sont repliés (« Voir le détail »).
- **Chaque choix montre sa conséquence en euros, avant de valider** : mensualité, coût total,
  effet sur la note, écriture comptable (composant `EcritureComptable`).
- **Couleurs de santé identiques partout** : sain = `good`, à surveiller = `thread` (or),
  dangereux = `bad`. Toujours accompagnées d'un mot (« sain », « à surveiller », « dangereux »),
  jamais la couleur seule.
- **Pédagogie en une phrase, puis une notion.** Une phrase d'aide sous chaque chiffre important ;
  au plus un `EncadreNotion` par carte (BFR, TEG, levier, sûreté, covenant…). Pas de mur de texte.
- **Pas de tableau de 120 lignes** : montrer les 6 à 12 premières lignes, « Tout voir » pour le reste.
- **Le dessin ne décide jamais d'un chiffre** : tous les chiffres viennent du moteur (règles pures
  testées) et des paramètres ; l'interface affiche et envoie des demandes au serveur.
- Mobile : tout s'empile en une colonne, aucune barre de défilement horizontale sur la page.
- Composants à réutiliser : `noyau/interface/ui` (Carte, Kpi, Jauge, Puce, Bouton, Tableau,
  Graphique, EncadreNotion, EcritureComptable, Message, Options, Curseur…). Ne pas recréer ce qui existe.
- Ton : tutoiement, phrases courtes, vocabulaire juste mais expliqué (« nantissement : tu donnes
  en garantie ton fonds de commerce »).

## 2. La page Banque

Une seule page, `/banque`, pleine largeur de l'écran de jeu :

```
┌ En-tête « Banque et prêt »
├ Bandeau de situation (4 Kpi, toujours visible) :
│   Trésorerie · Dette restante · Note de risque (A–E) · Prochaine échéance
├ Onglets :  Ma dette | Mon besoin | Emprunter | Garanties
└ Contenu de l'onglet
```

Onglet par défaut : « Ma dette » si l'entreprise a un prêt, sinon « Mon besoin ». L'onglet est
dans l'adresse (`/banque?onglet=emprunter`) : on peut faire un lien direct vers un onglet
(ex. le conseil de financement envoie vers « Emprunter » avec l'objet pré-rempli :
`/banque?onglet=emprunter&objet=equipement&montant=1500000`).

Le parcours se lit de gauche à droite : **besoin → offres → garanties → suivi de la dette**.

## 3. Les quatre chantiers

### Chantier A : « Ma dette » (tableau de bord de la dette)

Lignes de la carte : Liste des prêts, Échéancier, Vue d'ensemble de l'endettement.

- **Vue d'ensemble** : trois jauges avec seuil sain / à surveiller / dangereux (seuils en paramètres
  `dette_*`) : dette / fonds propres, années de remboursement (dette / résultat d'exploitation
  annuel), part du chiffre d'affaires qui part en remboursements. Une phrase de verdict en tête.
- **Une carte par prêt** : prêteur, objet, montant, taux, durée, capital restant dû avec barre de
  progression, prochaine échéance, sûretés données (pastilles). Dans chaque carte : le composant
  `ActionsPret` du chantier B.
- **Échéancier** dépliable par prêt : capital et intérêts séparés, graphique empilé
  capital / intérêts, échéances passées grisées.
- **Calendrier** des 12 prochaines échéances tous prêts confondus.
- En haut de l'onglet : le composant `BandeauIncidents` du chantier B.

### Chantier B : remboursement anticipé, report, incidents

Lignes de la carte : Remboursement anticipé, Renégocier ou reporter une échéance, Incident de paiement.

- **Remboursement anticipé** total ou partiel, avec indemnité prévue au contrat (paramètre).
  Avant de valider : économie d'intérêts, indemnité, gain net, écriture comptable.
- **Report d'échéance** : demander un délai quand la trésorerie est tendue ; le prêteur accepte ou
  refuse selon la note et le nombre de reports déjà accordés (paramètres), avec la raison.
- **Incident de paiement** : quand l'échéance ne peut pas être payée en fin de mois (règle à
  définir par le chantier, cohérente avec le découvert et les agios existants) : pénalité de retard,
  note dégradée, puis, après N incidents, **déchéance du terme** (tout le capital restant devient
  exigible). L'appel des sûretés en cas de déchéance est une fonction du chantier D, branchée à la
  fusion.
- Ce chantier est le seul à modifier la section « prêts » de la boucle de fin de mois
  (`noyau/regles/moteur/cloture.ts`), au plus juste.

### Chantier C : « Emprunter » (prêteurs et offres)

Lignes de la carte : Liste des prêteurs, Fiche d'un prêteur, Banque ou fonds, Relation bancaire,
Demander un prêt, Note de risque, Comparer les offres, Négocier, Refus motivé, Types de prêt.

- **Note de risque** A à E calculée par le moteur (endettement, rentabilité, ancienneté, découverts,
  incidents), avec les facteurs qui l'expliquent (« + rentable », « − découverts »). Affichée dans le
  bandeau de la page.
- **Prêteurs** fictifs (3 banques, 2 fonds), catalogue dans `packages/content` : profil, goût du
  risque, fourchette de taux, montant et durée max, délai de réponse, sûretés habituelles.
- **Demande en trois questions** : objet, montant, durée. Puis **les offres côte à côte** : taux,
  mensualité, coût total, TEG, sûretés, délai ; les refus sont affichés avec leur raison et ce qu'il
  faudrait changer. La meilleure offre est mise en avant, sans décider à la place du joueur.
- **Sûretés de chaque offre** : obtenues par `exigencesPourOffre` (chantier D) et affichées par le
  composant `SuretesOffre` (chantier D). Accepter une sûreté facultative fait baisser le taux en
  direct.
- **Négocier** : une tentative par offre (taux ou sûretés), résultat déterministe (graine), borné
  par le plancher du prêteur.
- **Types de prêt** : amortissable et in fine au minimum. Le chantier décide s'il ajoute crédit-bail,
  découvert autorisé ou affacturage, et note sa décision ici.
- **Relation bancaire** : historique par prêteur (échéances payées à l'heure, incidents) qui
  améliore ou dégrade ses offres suivantes.
- La demande actuelle (`demander-pret`) reste compatible ou est remplacée proprement par la
  signature d'une offre.

### Chantier D : « Mon besoin » et « Garanties »

Lignes de la carte : Calcul du besoin, Plan de financement, Alerte de trésorerie, Conseils ;
Caution du dirigeant, Nantissement, Gage des stocks, Hypothèque et privilège de prêteur de deniers,
Garantie publique, Package de sûretés par prêt, Covenants, Appel des sûretés en cas de défaut.

- **Mon besoin** : BFR (stocks + créances − dettes fournisseurs) + investissements prévus, en euros
  et en mois de ventes ; **plan de financement** 12 mois (emplois / ressources, reste à financer) ;
  **alerte de trésorerie** (prévision 3 mois, alerte avant découvert) ; **conseil** : le bon outil
  pour chaque besoin, avec un bouton qui ouvre « Emprunter » pré-rempli.
- **Sûretés** : `exigencesPourOffre` (sûretés obligatoires ou facultatives selon prêteur, note,
  objet, montant ; covenants), bornées par ce que l'entreprise possède (stocks, matériel, locaux).
  Caution du dirigeant proportionnée (réforme des sûretés de 2021). Garantie publique fictive
  inspirée de Bpifrance, avec commission.
- **Covenants** : vérification pure en fin de mois ; un manquement donne d'abord un avertissement,
  puis permet au prêteur d'exiger le remboursement (branché à la fusion avec la déchéance du chantier B).
- **Appel des sûretés** : fonction pure qui, pour un prêt déchu, dit ce qui est saisi ou payé par le
  garant (stock vendu, garantie publique qui paie sa part, caution…), avec les écritures en partie double.
- **Garanties** (onglet) : sûretés données par prêt, ce qu'elles couvrent, covenants avec jauge
  « marge avant manquement ».

## 4. Règles de partage entre chantiers (pour fusionner sans conflit)

| Chantier | Règles (moteur pur) | Serveur | Interface | Migration |
|---|---|---|---|---|
| A | `regles/dette/` | `serveur/dette/` (lecture) | `onglets/OngletDette.tsx`, `interface/dette/` (sauf `dette/actions/`) | aucune |
| B | `regles/remboursement/` + section prêts de `cloture.ts` | `serveur/api/` : ses actions | `interface/dette/actions/` | `0047_*` |
| C | `regles/offres/` | `serveur/api/` : ses actions | `onglets/OngletEmprunter.tsx`, `interface/emprunter/` | `0048_*` |
| D | `regles/suretes/`, `regles/besoin/` | `serveur/api/` : ses actions | `onglets/OngletBesoin.tsx`, `onglets/OngletGaranties.tsx`, `interface/besoin/`, `interface/garanties/`, `interface/suretes/` | `0049_*` |

- Chaque dossier de règles exporte par son propre `index.ts` (déjà branché dans `regles/index.ts`).
- **Contrat commun** : `regles/types.ts` (offres, sûretés, note, covenants) et
  `interface/contexte.ts`. On peut y ajouter un champ facultatif, jamais renommer ni retirer.
- **Composants « prises »** à signature figée : `ActionsPret` et `BandeauIncidents` (B, rendus par A),
  `SuretesOffre` (D, rendu par C), `exigencesPourOffre` (D, appelée par C).
- **Fichiers partagés** (`parametres-v1.json`, `noyau/regles/types/entreprise.ts`,
  `packages/server/src/index.ts`, `apps/web/app/api/actions/`) : uniquement des **ajouts**, groupés,
  avec un préfixe propre au chantier : A `dette_`, B `pret_anticipe_`, `pret_report_`, `pret_incident_`,
  C `preteur_`, `offre_`, `note_`, D `surete_`, `covenant_`, `besoin_`.
- `page.tsx` (coquille, bandeau, onglets) n'appartient à aucun chantier : il est complété à la fusion.
- Les migrations ne sont **jamais appliquées** à la base Supabase réelle par un chantier.

## 5. Décisions prises par les chantiers

Chaque chantier écrit ses décisions (périmètre retenu, règles choisies, écrans, ce qui est remis à
plus tard) dans son propre fichier : `decisions/A-dette.md`, `decisions/B-remboursement.md`,
`decisions/C-offres.md`, `decisions/D-besoin-garanties.md`.

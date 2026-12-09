# Chantier B : remboursement anticipé, report d'échéance, incidents de paiement

Décisions du 9 décembre 2026. Lignes de la carte : Remboursement anticipé, Renégocier ou reporter
une échéance, Incident de paiement. Tous les chiffres sont des paramètres (`pret_anticipe_*`,
`pret_report_*`, `pret_incident_*` dans `packages/content/parametres-v1.json`).

## Idée directrice

Un prêt a **un échéancier en cours**. Il naît à la signature ; chaque opération (remboursement
anticipé, report, impayé) le **recalcule à partir du capital restant dû**, et le moteur paie ensuite
l'échéancier recalculé. Le joueur voit toujours, avant de valider : ce que ça coûte, ce que ça
rapporte, la nouvelle mensualité, la nouvelle date de fin, l'écriture comptable.

Techniquement : champs facultatifs du type `Pret` (bloc « chantier B ») : `echeancierEnCours`
(capital, mois de départ, durée, premier numéro), `incidents`, `echeancesALHeure`,
`reportsAccordes`, `version`, `dechuAuMois`, `montantExige`. Sans eux, le prêt se comporte
exactement comme avant (échéancier d'origine).

## 1. Remboursement anticipé (action du joueur, à tout moment du mois)

- **Total** (solder le prêt) ou **partiel**. Un partiel doit valoir au moins **10 % du capital
  emprunté** (`pret_anticipe_part_min_capital_initial`), comme le permettent les contrats
  (Code de la consommation, art. L313-47).
- **Indemnité** : 3 % du capital remboursé par anticipation, **plafonnée à 6 mois d'intérêts** sur
  ce capital (`pret_anticipe_indemnite_taux`, `pret_anticipe_indemnite_plafond_mois_interets`). Ce
  sont les plafonds légaux des crédits immobiliers aux particuliers (art. R313-25), repris ici
  comme indemnité contractuelle d'un prêt professionnel (où elle est libre).
- **Partiel : le joueur choisit** entre deux options, chacune chiffrée :
  - « Finir plus tôt » (mensualité gardée, durée raccourcie) : **c'est l'option qui économise le
    plus d'intérêts**, proposée par défaut ;
  - « Payer moins chaque mois » (durée gardée, mensualité baissée) : soulage la trésorerie.
- Payé **sur la trésorerie disponible** : refus si la trésorerie après opération serait négative
  (on ne rembourse pas un prêt avec un découvert).
- Simulation : économie d'intérêts, indemnité, **gain net** (économie − indemnité ; s'il est
  négatif, l'écran le dit : « tu perds de l'argent à rembourser maintenant »).
- Écriture : `164` débit (capital), `668` débit (indemnité), `512` crédit.

## 2. Report d'échéance (action du joueur, avant la fin du mois)

- On reporte **l'échéance du mois en cours** : rien n'est prélevé à la fin du mois, l'échéancier
  repart le mois suivant avec le même nombre d'échéances (fin du prêt décalée d'un mois).
- **Coût** : les intérêts du mois ne disparaissent pas, ils sont **capitalisés** (intérêts
  intercalaires, `661` débit / `164` crédit) : la mensualité augmente un peu. Plus des **frais de
  dossier** (`pret_report_frais_centimes`, `627` débit / `512` crédit). L'écran montre le coût
  total : frais + intérêts supplémentaires sur toute la durée.
- **Accord ou refus motivé** du prêteur, dans cet ordre :
  1. prêt soldé ou déchu → refus ;
  2. pas d'échéance ce mois-ci (prêt signé ce mois, ou échéance déjà reportée) → refus ;
  3. au moins `pret_report_echeances_passees_min` (3) échéances déjà passées (« prouve d'abord ta
     bonne foi ») ;
  4. au plus `pret_report_max_par_pret` (2) reports sur la vie du prêt ;
  5. pas plus de `pret_report_incidents_max` (1) impayé en cours ;
  6. entreprise « en difficulté » → refus ;
  7. note de risque (chantier C, facultative) : score ≥ `pret_report_score_note_min` (40).
  Chaque refus dit ce qu'il faudrait changer.

## 3. Incident de paiement (fin de mois, moteur)

- Règle, cohérente avec le découvert et les agios : à la clôture, les échéances sont payées dans
  l'ordre des prêts **tant que la trésorerie reste au-dessus du découvert autorisé**
  (`pret_incident_decouvert_autorise_centimes`, −5 000 €). Sinon l'échéance est **impayée** :
  - elle n'est pas prélevée ; comme pour un report, les intérêts du mois sont capitalisés et
    l'échéancier est décalé d'un mois (`661` / `164`) ;
  - **pénalité de retard** : 7 % de l'échéance impayée (`pret_incident_penalite_taux`),
    prélevée sur le compte (`668` / `512`) ;
  - le compteur d'incidents du prêt augmente : il fait baisser la note (chantier C lit
    `Pret.incidents`).
- **Gradation** : 1er impayé = avertissement (à surveiller) ; 2e = mise en demeure (dangereux,
  « encore un impayé et la banque exige tout ») ; 3e (`pret_incident_nombre_avant_decheance`) =
  **déchéance du terme**.
- **Pardon** : `pret_incident_echeances_pour_effacer` (6) échéances payées à l'heure d'affilée
  effacent un incident.
- **Déchéance du terme** : tout devient exigible : capital restant + intérêts du mois +
  indemnité de 7 % du capital (`pret_incident_indemnite_decheance_taux`). Le prêteur **prélève la
  somme sur le compte** (`164` + `661` + `668` débit / `512` crédit) : le découvert explose, les
  agios suivent, et l'entreprise passe immédiatement « en difficulté ». Le prêt passe au statut
  `defaut`. Le résultat de clôture expose `prets.pretsDechus` : **point d'accroche de l'appel des
  sûretés (chantier D)**, qui viendra réduire ce découvert (garant qui paie, stock saisi…).

## Écrans (prises du chantier A)

`ActionsPret` (dans la carte de chaque prêt) :

```
┌ Prêt équipement · 8 432,10 € restants ───────────────────────────┐
│ [ Rembourser par anticipation ]  [ Demander un report ]           │
│ ┌ Rembourser par anticipation ─────────────────────────────────┐ │
│ │ Combien ?  (•) Tout solder   ( ) Une partie : [ 2 000 € ]     │ │
│ │ Ensuite ?  [Finir plus tôt ✓]  [Payer moins chaque mois]      │ │
│ │ Économie d'intérêts   312,40 €                                │ │
│ │ Indemnité (3 %)      − 60,00 €                                │ │
│ │ Gain net              252,40 €   sain                         │ │
│ │ Mensualité  455,20 € → 455,20 €   Fin : mars 2028 → oct. 2027 │ │
│ │ Écriture : 164 / 668 / 512                                    │ │
│ │                                   [ Confirmer le remboursement ]│ │
│ └───────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────┘
```

`BandeauIncidents` (haut de l'onglet « Ma dette », rien si tout va bien) :

```
┌ ● Dangereux · Mise en demeure ───────────────────────────────────┐
│ Échéance de novembre impayée sur le prêt équipement (455,20 €).   │
│ Pénalité prélevée : 31,86 €. Encore 1 impayé et la banque exige   │
│ tout le capital restant (8 432,10 €).                             │
│ Que faire : remonte ta trésorerie au-dessus de −5 000 € avant la  │
│ fin du mois (vends du stock, réduis les achats), ou demande un    │
│ report s'il t'en reste.                                           │
└───────────────────────────────────────────────────────────────────┘
```

Une alerte « à surveiller » s'affiche aussi **avant** l'incident, quand la trésorerie actuelle ne
couvre pas les échéances de fin de mois dans la limite du découvert autorisé.

## Événements enregistrés (table `evenements_prets`, migration 0047)

| type | quand | détail |
|---|---|---|
| `remboursement_anticipe` | action du joueur | montant, total, mode, indemnité, économie, nouvelle mensualité / durée |
| `report` | action du joueur | numéro reporté, intérêts capitalisés, frais, nouvelle mensualité |
| `impaye` | clôture | numéro, montant de l'échéance, intérêts capitalisés, pénalité, incidents après |
| `incident_efface` | clôture | incidents après |
| `decheance` | clôture | capital, intérêts, indemnité, total exigé |

La clôture ajoute aussi une explication au bilan du mois (`pret_impaye`, `pret_decheance`).

## Remis à plus tard

- Renégociation du taux (changer de taux en cours de prêt) : non retenue en V1.
- Remboursement anticipé d'un prêt in fine (chantier C) : même règle, l'échéancier recalculé
  restera amortissable tant que le type n'est pas porté par `Pret`.

## Fusion B + D : la déchéance et les garanties à la fin du mois (9 décembre 2026)

Règle décidée par l'orchestrateur avec l'accord de Mathieu ; code : `prononcerDecheance`
(`regles/remboursement/finDeMois.ts`), `traiterGarantiesFinDeMois` (`regles/suretes/finDeMois.ts`),
branchés dans `noyau/regles/moteur/cloture.ts` juste après les échéances ; migration 0050.

1. **Déchéance du terme** (3e impayé en cours, ou covenant manqué 2 mois de suite). Le prêteur exige
   capital restant + intérêts du mois (0 pour un covenant : l'échéance du mois est déjà traitée)
   + indemnité de déchéance (7 %).
   - Intérêts (661) et indemnité (668) sont des charges, **ajoutées à la créance du prêteur au 164** :
     c'est le compte de l'emprunt lui-même, déjà utilisé par le chantier B pour les intérêts
     capitalisés d'un impayé. Un compte 168 séparé n'apporterait rien au joueur et obligerait à
     suivre deux soldes pour une même dette exigible.
   - Il **prélève ce qu'il y a sur le compte, sans jamais le faire passer sous zéro** (164 / 512).
     Fini le prélèvement qui creusait un découvert géant.
   - Le reste dû reste au 164 (`Pret.capitalRestant`), `dechuAuMois` et `montantExige` sont posés.
2. **Appel des sûretés**, dans l'ordre du chantier D (hypothèque, gage du matériel, nantissement
   du fonds, gage des stocks, caution du dirigeant, garantie publique), sur ce reste dû réel.
3. **Après l'appel** : s'il reste une dette, le prêt est **en défaut** et l'entreprise **en
   difficulté** ; sinon le prêt est **soldé** et l'entreprise garde son statut (le découvert seul
   peut encore la mettre en difficulté, comme avant).
4. **Covenants** : chaque mois, pour chaque prêt actif qui en a. Fonds propres et EBE = base des
   mois clos lue dans le grand livre (`baseCovenants`, chargée seulement si un prêt actif a des
   covenants) + le mois en cours (pas du mois et écritures de la clôture). Dette = somme des capitaux
   restants, trésorerie = compte au moment du contrôle. Premier mois manqué : avertissement
   (événement `covenant_avertissement`) ; deuxième : déchéance. `Pret.manquementsCovenants` suit le
   compteur (colonne `loans.manquements_covenants`). Sans base (données absentes), rien n'est vérifié.
   Approximation assumée : l'EBE du mois en cours prend le résultat des pas du mois (ventes, achats,
   marketing), sans les écritures passées par une route en cours de mois.
5. **Enregistrement** (migration 0050, `appliquer_prets_du_lot` remplacée) : statut soldé / en
   défaut, compteur, constats (`loan_covenant_constats`), appels (`loan_suretes_appels`), sans doublon
   si un lot est rejoué ; local vendu sur hypothèque devenu loué (`workshops` : bail, loyer, charges,
   mois de signature), loyer du matériel vendu puis reloué (`workshops.loyer_materiel_centimes`,
   ajouté au loyer du local à la lecture), loyer des agencements de boutique reloués. Les stocks
   saisis passent par les stocks déjà enregistrés à chaque pas. Nouveaux événements de prêt :
   `covenant_avertissement`, `suretes_appelees`.
6. **Écran** : le bandeau d'incidents dit la cause (impayés ou covenant), ce qui a été prélevé, ce
   que les garanties ont rapporté et ce qui reste dû ; il prévient d'un covenant manqué, et signale
   un mois durant un prêt soldé par ses garanties.

# Chantier A : « Ma dette » (décisions du 9 décembre 2026)

## La question du joueur

En ouvrant l'onglet, le joueur se demande **« Est-ce que ma dette est grave ? »**, puis
**« Combien je paie, et quand ? »**, puis **« Qu'est-ce que je peux faire ? »**. L'écran suit cet ordre :
verdict, prêts, calendrier. Une décision à la fois : la seule action proposée dans une carte de prêt est
celle du chantier B (`ActionsPret`) ; sinon, aller emprunter ou calculer son besoin.

## Périmètre retenu

- **Verdict d'endettement** en tête : une phrase (« Ta dette est saine », « à surveiller »,
  « dangereuse »), la couleur toujours doublée du mot, et les ratios en cause nommés.
- **Trois jauges** avec leurs seuils (paramètres `dette_*`) :
  1. *Dette / fonds propres* : capital restant dû / (capital social 101 + résultat cumulé).
  2. *Années de remboursement* : dette / résultat d'exploitation annuel (comptes 60 à 65 et 681 en
     charges, 70 à 75 et 781 en produits ; ni intérêts 661, ni impôt 695).
  3. *Part du chiffre d'affaires en remboursements* : échéances des 12 prochains mois (capital +
     intérêts) / chiffre d'affaires annuel (707).
- **Une carte par prêt actif** (et en défaut) : objet, montant, taux, durée, capital restant avec barre de
  progression, prochaine échéance (capital / intérêts), intérêts payés et restant à payer, date de fin,
  `ActionsPret`. Pastilles de sûretés : emplacement prévu, vide tant que `loans` n'en porte pas
  (chantier D, à brancher à la fusion).
- **Échéancier dépliable** (`<details>`, sans JavaScript) : graphique empilé capital / intérêts (par mois
  jusqu'à 24 échéances, par année au-delà), échéances passées grisées, tableau des 12 prochaines lignes,
  « Tout voir » pour le reste.
- **Calendrier des 12 prochains mois** tous prêts confondus, avec le total à prévoir par mois.
- **Prêts remboursés** : repliés en bas.
- **État vide** : « Aucune dette » avec deux liens (`/banque?onglet=besoin`, `/banque?onglet=emprunter`)
  et l'idée du levier en une phrase.

## Règles choisies

- Niveau d'un ratio : `valeur ≤ seuil à surveiller` → sain ; `≤ seuil dangereux` → à surveiller ; au-delà →
  dangereux. Verdict global = le pire des ratios connus.
- Cas limites : aucune dette → ratios à 0, verdict « sans dette ». Fonds propres nuls ou négatifs avec une
  dette → ratio non calculable, **dangereux** (la société doit plus qu'elle ne possède). Résultat
  d'exploitation nul ou négatif avec une dette → **dangereux** (l'activité ne rembourse rien). Chiffre
  d'affaires nul avec des échéances à venir → **dangereux**.
- **Annualisation** : le jeu vit à l'heure réelle, une entreprise peut n'avoir que quelques jours. On prend
  les 12 derniers mois au plus, depuis la création, en comptant le mois en cours et le mois de création au
  prorata du temps écoulé, puis on ramène à 12 mois. En dessous de `dette_historique_min_mois` (une
  semaine), les deux ratios d'activité sont « pas encore calculables » (gris, mot « inconnu ») et ne
  comptent pas dans le verdict.
- Le résultat d'exploitation est retenu (comme le demande la conception commune) plutôt que l'EBE : plus
  simple à expliquer, et plus prudent (amortissements compris). Les covenants du chantier D parlent
  d'EBE : notion différente, assumée.
- Une échéance non payée dont le mois est passé est affichée « non payée » ; les conséquences
  (pénalités, déchéance) sont celles du chantier B.
- Si `loan_schedules` est vide pour un prêt, l'échéancier est recalculé par `genererEcheancier`
  (mêmes règles que la clôture) ; les échéances dont le capital restant après est ≥ au capital restant dû
  sont comptées payées.
- Fonds propres et activité sont lus dans `ledger_entries` (somme par compte, sans reconstruire le grand
  livre) : une écriture déséquilibrée ne casse pas l'onglet.

## Maquette

```
┌ [BandeauIncidents]                                        (chantier B, rien si tout va bien)
├ ┌ Verdict ─────────────────────────────────────────────────────────────────┐
│ │ ● À surveiller  « Ta dette est supportable, mais ton activité la rembourse│
│ │                   lentement. »                                             │
│ │ Dette totale 42 000 €   À rembourser sur 12 mois 9 800 € (dont 1 100 €     │
│ │ d'intérêts)                                                                │
│ │ [jauge] Dette / fonds propres     0,8   sain          (seuils 1 et 2)      │
│ │ [jauge] Années de remboursement   4,1 ans  à surveiller (3 et 5)           │
│ │ [jauge] Part du CA remboursée     7 %   sain          (10 % et 20 %)       │
│ └───────────────────────────────────────────────────────────────────────────┘
├ Mes prêts (2)                          ┌ Calendrier 12 mois ─────┐
│ ┌ Prêt d'équipement · 15 000 € ──────┐ │ déc. 2026   812 €       │
│ │ 4,2 % · 60 mois · fin nov. 2031    │ │ janv. 2027  812 €       │
│ │ ████████░░░░░░░ 38 % remboursé     │ │ …                       │
│ │ Restant 9 300 €  Prochaine 278 €   │ └─────────────────────────┘
│ │  (dont 32 € d'intérêts) le 31 déc. │   [EncadreNotion : capital
│ │ Intérêts payés / à payer           │    ou intérêts ?]
│ │ [sûretés] [ActionsPret]            │
│ │ ▸ Voir l'échéancier (graphique)    │
│ └────────────────────────────────────┘
└ ▸ Prêts remboursés (1)
```

Mobile : tout s'empile, le calendrier passe sous les prêts.

## Remis à plus tard

- Pastilles de sûretés réelles (données du chantier D) et prochaine échéance dans le bandeau de la page
  (`page.tsx`, à la fusion : `tableauDeBordDette(...).calendrier[0]` la donne).
- Historique des ratios mois par mois (il faudrait des clôtures archivées).
- Lien entre une échéance et son écriture comptable dans le journal.

# Chantier C : « Emprunter » (prêteurs, note de risque, offres, négociation)

> Mis à jour le 10 décembre 2026 : la note, l'examen des demandes, la prime de risque et les
> prêteurs suivent désormais `E-note-financements.md`, qui l'emporte sur les sections 2 à 4 et 7.

Décisions du 9 décembre 2026. Le document commun (`../CONCEPTION.md`) fait foi ; ce fichier dit
ce que le chantier C a choisi et pourquoi.

## 1. L'idée de jeu

Emprunter, c'est **mettre cinq prêteurs en concurrence** sur une même demande. Chacun répond avec
une offre chiffrée ou un refus motivé. Les vrais choix :

- **pas cher mais lent et exigeant** (banques) contre **cher mais immédiat et tolérant** (fonds) ;
- **amortissable** (on rembourse un peu de capital chaque mois) contre **in fine** (on ne paie que
  les intérêts, et tout le capital à la fin : mensualités légères, coût total plus élevé) ;
- **accepter une sûreté facultative** pour faire baisser le taux (chantier D) ;
- **négocier** : une seule tentative par prêteur, sur le taux ou sur les garanties.

La note de risque (A à E) est le fil conducteur : elle fixe la prime de risque, ouvre ou ferme
la porte des prêteurs, et pèse sur la négociation. L'améliorer est un objectif de jeu.

## 2. Les cinq prêteurs (noms fictifs, `packages/content/preteurs-v1.json`)

| Prêteur | Profil | Accepte jusqu'à | Taux | Délai | Ce qui le distingue |
|---|---|---|---|---|---|
| Banque du Faubourg | banque nationale | note B | le moins cher | 6 h | prudente, gros montants, peu souple |
| Crédit de la Vallée | banque régionale coopérative | note C (D pour l'immobilier) | moyen, remise immobilier | 4 h | aime l'immobilier, la fidélité compte double, in fine possible |
| Banque des Ateliers | banque en ligne des artisans | note C | moyen, remise équipement | 1 h | rapide, petits montants (80 000 €), frais fixes bas |
| Méridien Dette Privée | fonds | note D | cher | immédiat | tolère 1,5 fois plus d'endettement, in fine, souple |
| Audace Rebond | fonds de retournement | note E | très cher | immédiat | dernier recours, prête même en difficulté |

Le **délai** est un vrai effet : l'offre d'une banque n'est signable qu'après son délai, compté
depuis le dépôt de la demande. Un fonds signe tout de suite. Une demande déposée reste valable
72 h (paramètre `offre_validite_heures`).

## 3. La note de risque

Score de 0 à 100 = base (55) + cinq facteurs bornés, chacun affiché au joueur avec son effet :

| Facteur | Mesure | Effet |
|---|---|---|
| Endettement | dette / fonds propres | +20 sans dette, 0 à 1 fois, −20 à 3 fois et au-delà (ou fonds propres négatifs) |
| Rentabilité | résultat / chiffre d'affaires sur 12 mois | de −20 (perte de 10 %) à +20 (bénéfice de 10 %) ; −10 sans chiffre d'affaires |
| Ancienneté | mois depuis la première écriture | de −15 (création) à +15 (24 mois) |
| Découverts | mois de découvert consécutifs | −8 par mois, au plus −24 |
| Incidents | incidents de paiement (chantier B) | −12 par incident, au plus −36 |

Lettres : A ≥ 80, B ≥ 65, C ≥ 50, D ≥ 35, sinon E. Une société qui démarre sans dette est en C :
elle trouve preneur, mais pas à la Banque du Faubourg.

Remplace la prime de risque AE-4 (endettement / trésorerie, découverts) par une **prime par
lettre** (0 ; 0,3 ; 0,6 ; 1,2 ; 2 points), calée sur l'écart de 0,6 point observé par la Banque de
France entre bonnes et faibles cotations. Les plafonds AE-4 (durées, montant par objet, dette
totale ≤ multiple de la trésorerie) restent appliqués ; un fonds multiplie le plafond
d'endettement par son facteur de tolérance.

## 4. Le taux d'une offre

`taux = €STR + marge de l'objet + prime de la note + ajustement du prêteur + majoration in fine
− remise objet préféré − bonus de relation − baisse des sûretés choisies − baisse négociée`,
jamais sous le plancher du prêteur (`€STR + marge plancher`). Chaque morceau est montré.

**Coût total du crédit** = intérêts + frais de dossier + coût des sûretés. **TEG** : taux annuel
qui égalise l'argent réellement reçu (montant − frais − sûretés) et les échéances (taux mensuel
× 12, comme pour un prêt professionnel). La meilleure offre est celle au coût total le plus bas ;
elle est signalée, jamais choisie à la place du joueur.

## 5. Négociation

Une tentative par prêteur et par demande, sur le **taux** (baisse fixe du prêteur, bornée par son
plancher) ou sur les **garanties** (sa sûreté obligatoire la plus lourde devient facultative).
Chances = souplesse du prêteur + effet de la note (+10 points par lettre au-dessus de C) + 15 points
si client fidèle, entre 5 et 90 %, affichées avant d'essayer. Tirage déterministe : graine =
société + prêteur + levier + mois de jeu. Recommencer une demande le même mois redonne le même
résultat : on ne peut pas « relancer les dés ». Un échec ne coûte rien d'autre que la tentative.

## 6. Relation bancaire

Par prêteur : échéances payées (table `loan_schedules`, statut `payee`) et incidents (chantier B,
0 en attendant). Bonus de taux de 0,02 point par échéance payée (le double au Crédit de la Vallée),
au plus 0,3 point ; malus de 0,2 point par incident. Niveaux : nouveau client, client, client
fidèle (12 échéances sans incident), relation dégradée (au moins un incident).

## 7. Types de prêt

- **Gardés** : amortissable et in fine.
- **Crédit-bail : non** pour l'instant. Il demande un bien loué distinct de l'achat de machines et
  de locaux (chantiers Locaux et Production), avec option d'achat : trop transverse pour ce chantier.
- **Découvert autorisé : non.** Le découvert existe déjà (agios de fin de mois) ; une autorisation
  changerait la clôture, qui appartient au chantier B.
- **Affacturage : non.** Il faut céder les créances revendeurs, que le moteur encaisse
  automatiquement à 60 jours : à faire avec le chantier Stock et ventes.

## 8. Comptabilité de la signature

Une seule écriture équilibrée par la fonction SQL `signer_offre_pret` (qui appelle `creer_pret`) :
512 au débit du montant, 164 au crédit du montant (mise à disposition) ; puis une écriture
`frais_pret_<id>` : 6228 au débit des frais et sûretés, 512 au crédit. (Le plan comptable n'a pas
encore de compte 627 « Services bancaires » : à ajouter à la fusion si souhaité.)

## 9. À brancher à la fusion

- **Clôture (chantier B)** : pour un prêt in fine, la boucle de fin de mois doit prendre
  `echeancierPret(capital, taux, durée, mode)` au lieu de `genererEcheancier`, et
  `stockageSupabase` doit lire `loans.mode` dans `Pret.mode`. Sans cela, un prêt in fine serait
  remboursé comme un amortissable.
- **Incidents (chantier B)** : passer le nombre d'incidents à `noteRisque` et à `relationBancaire`.
- **Bandeau** : `<PastilleNote note={…} />` (`interface/emprunter/PastilleNote.tsx`).

## 10. L'onglet

```
┌ Ta note : [ C  à surveiller ] 52/100   + sans dette (+20) − jeune entreprise (−15) …  [Pourquoi ?]
├ 1. Ta demande ─────────────────────────────────────────────────────────────────────────────
│   Objet [Trésorerie][Équipement][Immobilier]   Montant ═══●════ 15 000 €   Durée [36 mois ▾]
│   Remboursement [Amortissable][In fine]                       [Déposer ma demande aux 5 prêteurs]
├ 2. Les réponses ───────────────────────────────────────────────────────────────────────────
│  ┌ Crédit de la Vallée ★ moins cher ┐ ┌ Banque des Ateliers ┐ ┌ Méridien (fonds) ┐ ┌ Faubourg ┐
│  │ 4,62 %   458 € / mois           │ │ 4,91 %  …           │ │ 7,1 %  …         │ │ Refus     │
│  │ coût total 1 482 €   TEG 5,0 %  │ │                     │ │ immédiat         │ │ note B    │
│  │ sûretés (D)   [Négocier]        │ │                     │ │                  │ │ requise   │
│  │ signable dans 3 h 40 / [Signer] │ │                     │ │                  │ │ → conseil │
│  └─────────────────────────────────┘ └─────────────────────┘ └──────────────────┘ └───────────┘
├ 3. Signature : récapitulatif + écriture comptable (aperçu) + [Confirmer]
└ Les prêteurs (fiches dépliables) · relation bancaire
```

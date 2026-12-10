# Note de risque, types de financement et prêteurs (10 décembre 2026)

Document de propositions : https://claude.ai/artifact/KTwiWnT3Eek8rgNZqMQjGJ. Mathieu a demandé de
le coder directement ; les recommandations du document sont retenues, sauf ce qui est listé en fin
de fichier. Chiffres : `packages/content/parametres-v1.json` (préfixes `note_`, `offre_`,
`surete_recuperation_`, date 2026-12-10) et `packages/content/preteurs-v1.json`.

## 1. La note (regles/offres/note.ts)

Calquée sur la cotation Banque de France (guide de référence 2026). Score = 50 + quatre axes +
malus de comportement, calculé sur les **mois clos** (12 au plus, ramenés à un an).

| Axe | Mesure | Points |
|---|---|---|
| Rentabilité | EBE / chiffre d'affaires | −15 à +15 (plein à 15 %) ; −10 sans ventes |
| Capacité de remboursement | dette / CAF, en années | +20 sous 2 ans, 0 à 4 ans, −20 à 7 ans ou CAF ≤ 0 avec dette |
| Solvabilité | dette / fonds propres | +15 sans dette, 0 à 1 fois, −15 à 3 fois ou fonds propres négatifs |
| Liquidité | trésorerie en mois de charges (60 à 66) | −10 à zéro ou à découvert, 0 à 1 mois, +10 à 3 mois |
| Comportement | mois de découvert, impayés en cours | −8 par mois (−24 max), −12 par impayé (−36 max) |

Lettres inchangées (A ≥ 80, B ≥ 65, C ≥ 50, D ≥ 35). **Verrous** (la lettre ne peut pas être
meilleure) : moins de 6 mois clos → C, note « provisoire » ; moins de 12 → B ; fonds propres sous
la moitié du capital → C ; CAF négative ou fonds propres négatifs → D ; un impayé en cours → D,
deux → E. L'ancien facteur « ancienneté » disparaît (remplacé par les deux premiers verrous).

## 2. L'examen de chaque demande (regles/offres/offres.ts)

Remplace, pour les offres, le plafond AE-4 « dette ≤ multiple de la trésorerie ».

- **Couverture des échéances** : CAF mensuelle ÷ (échéances en cours + nouvelle échéance) ≥
  `couverture_min` du prêteur (1,3 / 1,2 / 1,2 / 1,1 / 0). Pas mesurée quand la note est
  provisoire : le prêteur juge alors sur l'apport.
- **Apport** (équipement, immobilier) : le prêteur finance au plus (1 − `apport_min`) du projet ;
  la trésorerie doit couvrir la part de l'entreprise (prêt × part ÷ (1 − part)).
- **Adossé au stock** (dernier recours) : au plus la valeur du stock vendu en urgence (60 %).
- Refus motivés avec le montant qui passe (`montantMaximalPreteur` résout couverture et apport).
- La dette revérifiée sous verrou à la signature devient « dette actuelle + ce prêt » (même
  fonction SQL, aucune migration).

## 3. Le taux (regles/risque.ts)

`taux = €STR + marge du produit + défaillance de la lettre × perte en cas de défaut + ajustement
− remises`. Défaillance à 1 an = moyenne des cotes Banque de France correspondantes (A 0,05 %,
B 0,23 %, C 1,1 %, D 3,8 %, E 8,8 %) ; perte sans garantie 45 %. Chaque sûreté efface la part
de perte qu'elle rapporterait (mêmes décotes que l'appel des sûretés : local 75 %, matériel 50 %,
stock 60 %, caution 50 %, garantie publique 100 % de sa quotité). Les sûretés imposées sont dans
la prime ; une facultative baisse le taux de ce qu'elle efface, jamais plus que la prime restante.
Marges des offres : stock 1,4, équipement 1,2, immobilier 1,0 point (`offre_marge_estr_*`), soit
≈ 3,7 % pour un prêt d'équipement noté B avec l'€STR de décembre 2026.

## 4. Produits

- **Crédit de stock** (objet `tresorerie` gardé en base) : 3 à 12 mois, in fine possible.
- **Équipement** : toujours amortissable. **Immobilier** : in fine possible.
- Les règles AE-4 (`pret_*`) restent pour l'ancien prêt et l'achat de local (dossier Locaux).

## 5. Prêteurs

Faubourg (A–B, C avec garantie publique imposée), Vallée (A–C, D en immobilier), Ateliers (A–C),
**Prêtons Ensemble** (plateforme de prêt participatif, B–D, caution toujours, 24 h), Audace Rebond
(dernier recours, D–E, crédit de stock adossé au stock). Méridien est gardé au catalogue
(`actif: false`) pour les prêts déjà signés, et reviendra avec les groupes et les LBO.

## 6. Pas fait dans ce lot (fichiers d'autres personnes ou partagés)

- **Découvert autorisé** : touche la clôture du mois (`noyau/`), le stockage et demande une
  migration. À annoncer à Elsa et Skander, numéro de migration à réserver.
- **Déblocage sur facture** : l'argent irait au vendeur de la machine ou du local ; demande les
  achats des dossiers Production et Locaux.
- **Collecte qui peut échouer** (plateforme) et **médiation du crédit** : plus tard.
- **Achat de local** (dossier Locaux) : utilise toujours l'ancien prêt AE-4 et ses marges.

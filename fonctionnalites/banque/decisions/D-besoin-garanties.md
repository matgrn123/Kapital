# Chantier D : « Mon besoin » et « Garanties » (9 décembre 2026)

Décisions du chantier D (voir `../CONCEPTION.md`). Tous les chiffres sont dans
`packages/content/parametres-v1.json` (préfixes `besoin_`, `surete_`, `covenant_`, date 2026-12-09).

## 1. « Mon besoin » : une question, trois réponses

**De combien ai-je besoin, pour quoi, et avec quel outil ?**

- **Rythme courant** : moyenne des 3 derniers mois clos (`besoin_mois_historique`) des entrées et
  sorties d'argent d'exploitation, lues dans le grand livre (compte 512). Une écriture qui touche un
  emprunt (16x), le capital (101), un compte courant (455) ou une immobilisation / un dépôt (classe 2)
  est écartée : ces flux sont projetés à part. Pas de mois clos = pas de rythme, et l'écran le dit.
- **Plan 12 mois** : trésorerie d'aujourd'hui + rythme − échéances connues des prêts (même règle que
  la clôture) − projets du joueur. Emplois (projets, capital remboursé) / ressources
  (autofinancement = activité − intérêts) dans « Voir le détail ».
- **Besoin** = coussin de sécurité − trésorerie au point le plus bas (0 si jamais en dessous).
  Coussin = 1 mois de décaissements courants, au moins 2 000 €. L'écran montre le calcul ligne à ligne.
- **Projets** : simulation dans le navigateur (matériel, boutique, local, stock, montant, mois de
  paiement). Rien n'est enregistré : le moteur (`analyserBesoin`, pur) tourne côté client.
- **Alerte 3 mois** : la même projection **sans** les projets (« si tu ne changes rien ») :
  dangereux = découvert, à surveiller = sous le coussin, sain sinon ; fiabilité affichée.
- **BFR** = stocks (31 + 35) + créances (411) − fournisseurs (401), en mois de ventes ;
  au-delà de 2 mois, « à surveiller ».
- **Conseil** (règles) : le besoin est découpé dans l'ordre local → prêt immobilier (15 ans),
  matériel / boutique → prêt d'équipement (48 ou 60 mois), reste → prêt de trésorerie (12 mois) ;
  durées bornées par `pret_duree_*`, montant arrondi au millier supérieur et borné par le plafond
  (signalé). Bouton : `/banque?onglet=emprunter&objet=…&montant=…&duree=…`. Si l'activité perd de
  l'argent, premier conseil : « arrêter l'hémorragie » (lien vers le point mort), un prêt ne règle rien.

```
┌ DE COMBIEN AS-TU BESOIN ?           ┌ D'où vient ce chiffre (point bas, mars 2027)
│ 34 152 €   [à financer]             │ Trésorerie aujourd'hui        70 342 €
│ pour ne jamais passer sous ton      │ + activité                     4 098 €
│ coussin (2 000 €)…                  │ − échéances                   16 591 €
│                                     │ − projets                     90 000 €
│                                     │ = point bas                  −32 152 €
│                                     │ besoin = coussin − point bas  34 152 €
├ Alerte 3 mois [sain] ┬ BFR 228 € [0,1 mois · sain] ┬ Rythme +342 €/mois [sain]
├ Plan 12 mois : barres vert / or / rouge, ligne du coussin ┬ Simulation : projets
├ Conseils : [Prêt d'équipement 35 000 € sur 48 mois → Voir les offres]
└ Notions : BFR · Financer le long terme avec du long terme
```

## 2. Sûretés : quelles garanties, quand (`exigencesPourOffre`)

Droit à jour de l'ordonnance n° 2021-1192 du 15 septembre 2021 (en vigueur le 1er janvier 2022).

| Sûreté (type du contrat) | Ce que c'est en droit | Quand |
|---|---|---|
| `hypotheque` | Prêt immobilier : **hypothèque légale spéciale du prêteur de deniers** (C. civ. art. 2402, 2°), qui remplace l'ancien privilège de prêteur de deniers et prend rang à son inscription. Autre prêt : hypothèque conventionnelle par acte notarié (art. 2409 s.) sur un local déjà possédé. | Immobilier : imposée, couvre tout, frais 1 %. Autre objet, local possédé et prêt ≥ 15 000 € : au choix. |
| `nantissement_materiel` | **Gage sans dépossession de droit commun** (art. 2333 s., registre art. 2338). Le nantissement de l'outillage et du matériel (C. com. L525-1 s.) a été **abrogé** (ord. 2021, art. 28). Le nom du type est gardé (contrat commun). | Prêt d'équipement : imposé, sauf petit prêt bancaire (< 15 000 €, note A ou B) où il est au choix. |
| `gage_stocks` | **Gage de droit commun** sur choses fongibles (art. 2333 et 2342 ; vente art. 2346, attribution art. 2347, pacte commissoire art. 2348). Le gage des stocks du Code de commerce (L527-1 s.) a été **abrogé** (ord. 2021, art. 28). | Prêt de trésorerie avec du stock : imposé par un fonds ou en note D/E, au choix sinon. Couvre 50 % de la valeur des stocks. |
| `nantissement_fonds` | Nantissement du fonds de commerce (C. com. L142-1 s.), matériel compris s'il est désigné (L142-2). | Prêt de trésorerie avec du matériel : imposé (fonds, note ≠ A/B ; banque, note D/E), au choix sinon. Couvre 70 % du matériel net. |
| `caution_dirigeant` | Cautionnement (art. 2288 s.), mention de la main de la caution (art. 2297), **proportionnalité** : réduit à ce que la caution pouvait payer (art. 2300), mise en garde (art. 2299), recours contre la société (art. 2308, 2309). | Imposée par un fonds et dès la note C ; au choix sinon. 50 % du prêt, **plafonnée** aux moyens présumés du dirigeant (50 000 €). |
| `garantie_publique` | Fonds de garantie **fictif**, inspiré de Bpifrance : indemnise la banque d'une quotité de sa perte finale ; ne profite qu'à la banque (ta dette reste due). | Banque seulement, hors immobilier, notes B à D (imposée en D). Quotité 50 %, commission 0,8 %/an sur l'encours moyen, payée à la signature. |

- Une sûreté facultative baisse le taux de `surete_baisse_taux_*` × part du prêt couverte ;
  une sûreté imposée a `baisseTaux = 0` (déjà dans le prix). Obligatoires listées d'abord.
- Aides pour le chantier C : `suretesRetenues`, `suretesBaisseTaux`, `suretesCout`,
  `valeursPourSuretes(entreprise, mois)` (remplit `valeurStocks` / `valeurMateriel` / `valeurLocauxPossedes`),
  `reglesExigencesV1`, `exigencesPourOffreAvecRegles`. Textes : `DESCRIPTION_SURETES`, `DESCRIPTION_COVENANTS`.

**Covenants** (prêt ≥ 20 000 € ou fonds) : dette / fonds propres ≤ 2 (banque) ou 3 (fonds) ;
dette / EBE ≤ 3,5 ou 5 si durée ≥ 24 mois ; trésorerie ≥ 10 % du montant pour un prêt de trésorerie
(et toujours en note D/E). Vérification (`verifierCovenants`) : marge = distance au seuil en part du
seuil ; < 0 manquement (dangereux), < 15 % à surveiller, sinon sain. Ratio infini (EBE ou fonds
propres ≤ 0 avec une dette) = manquement. Suite (`suiteCovenants`) : 1er mois de manquement =
avertissement (tient lieu de mise en demeure, Cass. 1re civ. 22 juin 2017, n° 16-18.418) ;
2e mois consécutif = **exigible** (clause d'exigibilité anticipée) ; un mois respecté remet à zéro.

## 3. Appel des sûretés (`appelerSuretes`, prêt déchu)

Montant exigible = capital restant dû (pénalités : chantier B). Ordre : hypothèque, gage du matériel,
nantissement du fonds, gage des stocks, caution, garantie publique (perte finale).

| Sûreté | Ce qui se passe | Écriture |
|---|---|---|
| Hypothèque | Local vendu à 75 % de sa VNC ; le prix va au prêteur (dans la limite du garanti), l'excédent revient. *Simplification* : vendu occupé, l'acquéreur te le loue (0,65 %/mois du prix). | 2813 D amort., 675 D VNC, 164 D imputé, 512 D excédent / 213 C brut, 775 C prix |
| Gage du matériel, fonds | Matériel (et agencements pour le fonds) vendu à 50 % de sa VNC ; *simplification* : un loueur le rachète et te le loue (2,5 %/mois du prix, ajouté au loyer). | même schéma avec 2154/2815 (2135/28135) |
| Gage des stocks | Juste assez de chaque ligne de stock saisie pour couvrir (après décote de 40 %). | 164 D, 512 D excédent, 671 D décote / 31 C, 35 C |
| Caution | Le dirigeant paie (dans la limite de son engagement) ; la société lui doit la somme. La déchéance n'atteint la caution que par clause (art. 1305-5) : clause usuelle retenue. | 164 D / 455 C |
| Garantie publique | Le garant verse sa quotité de la perte finale **à la banque** ; aucune écriture chez toi, ta dette reste entière. | aucune (événement seulement) |

Partie double testée (`enEquilibre` après chaque scénario). Comptes nouveaux : 455, 671, 675, 775
(`COMPTES_APPEL_SURETES`), ajoutés au grand livre par la fonction.

## 4. Branchement à la fusion avec le chantier B (ne pas modifier `cloture.ts` avant)

1. **Plan comptable** : ajouter `COMPTES_APPEL_SURETES` à `PLAN_COMPTABLE_V1`
   (`noyau/regles/comptabilite/planComptable.ts`) et à `apps/web/lib/comptes.ts`, sinon
   `construireGrandLivre` refusera les écritures 455 / 671 / 675 / 775.
2. **Données** : `Pret` doit porter ses sûretés et covenants (lus de `loans.suretes` / `loans.covenants`
   avec `lireSuretesStockees` / `lireCovenantsStockes`) et le compteur de manquements (dernier
   `loan_covenant_constats.manquements_consecutifs`) : champs facultatifs à ajouter à `Pret` et à
   `StockageSupabase.chargerEtat`.
3. **Dans `cloturerMois`**, juste après la section « Prêts : échéances » (B), avant « Déclaration TVA » :
   - Covenants : `mesures = mesuresCovenantsDepuisGrandLivre(glComplet, mois, reglesCovenantsDepuis(params))`
     où `glComplet` = grand livre de l'entreprise **depuis sa création** + écritures de la clôture
     (le `gl` de `cloturerMois` ne contient que le mois : passer l'historique dans `DonneesFinMois`,
     ou y passer directement des `MesuresCovenants` calculées par l'orchestrateur). Puis par prêt :
     `constats = verifierCovenants(pret.covenants, mesures, R)` ;
     `suite = suiteCovenants(pret.manquementsCovenants ?? 0, constats, R)`.
     `suite.consequence === "exigible"` → B prononce la déchéance du terme (même chemin que ses incidents).
     Enregistrer `constats` + `suite` dans `loan_covenant_constats` (une ligne par covenant, clé unique
     loan_id, mois_jeu, type) et un événement du journal si avertissement / exigible.
   - Appel : pour chaque prêt déchu ce mois-ci, `r = appelerSuretes({ entreprise: ent, pret, suretes: pret.suretes,
     mois, grandLivre: gl, regles: reglesSuretesDepuis(params) })` ; puis `gl = r.grandLivre`,
     `ecrituresCloture.push(...r.ecritures)`, `ent = r.entreprise`. La trésorerie de fin est
     recalculée par la clôture depuis `ecrituresCloture` : aucun double compte. Enregistrer
     `r.evenements` dans `loan_suretes_appels` et dans le journal ; passer le prêt à `defaut` si
     `r.resteDu > 0`, `solde` sinon.
4. **Persistance** de l'entreprise modifiée par l'appel : `workshops` (plus de `mode_detention` achat,
   loyer, bail), matériel (via le grand livre), `points_de_vente.loyer_mensuel_centimes`, stocks.

## 5. Remis à plus tard

- Patrimoine personnel du dirigeant suivi dans le jeu (aujourd'hui : un plafond en paramètre).
- Remboursement du compte courant 455 au dirigeant (une action « me rembourser »).
- TVA sur les ventes forcées de stock (non collectée dans le jeu).
- Mainlevée des sûretés au remboursement total (implicite : un prêt soldé n'est plus affiché).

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

import type {
  Centimes,
  IdEntreprise,
  IdMatiere,
  IdPret,
  IdProduit,
  IdSalarie,
  MoisJeu,
} from "./primitifs.js";
import type { MaterielAtelier, ModulePose } from "../../../fonctionnalites/production/regles/atelier/effetsPlan.js";

export type Gamme = "entree" | "milieu" | "haut";
export type EtapeEntreprise = 0 | 1 | 2 | 3;
/**
 * Compteurs depuis la création, mis à jour à chaque clôture : ils servent à
 * constater le passage d'étape. Absents = 0 (entreprise créée avant AE-2).
 */
export type CumulsEtape = {
  /** Pièces vendues au total, tous canaux. */
  readonly piecesVendues: number;
  /** Chiffre d'affaires cumulé hors taxes, en centimes. */
  readonly chiffreAffairesHt: Centimes;
};

export type StatutEntreprise = "active" | "en_difficulte" | "liquidee";

export type Proprietaire =
  | { readonly type: "joueur"; readonly idProfil: string }
  | { readonly type: "pnj" };

/** AE-10 : la boutique est un troisième canal, servi par le stock propre de chaque point de vente. */
export type Canal = "vente_directe" | "revendeur" | "boutique";

/** AE-10 : un vendeur ne produit pas et n'occupe pas de poste de l'atelier ; il plafonne les ventes de la boutique. */
export type Poste = "artisan" | "encadrement" | "vendeur";

export type Salarie = {
  readonly id: IdSalarie;
  readonly poste: Poste;
  readonly salaireBrutMensuel: Centimes;
  readonly ancienneteMois: number;
  readonly experienceMois: number;
  /**
   * Heure du jeu de l'embauche (ms depuis le 1er janvier 1970, comme `heureJeuMs`). L'expérience
   * qui fixe le rendement est comptée en jours depuis cet instant (`experienceEnJours`). Absente
   * (banc d'essai, tests) : embauché au début du mois, `experienceMois` mois complets plus tôt.
   */
  readonly embaucheMs?: number;
};

/** Bail d'un local (AE-5) : dépôt de garantie, charges, mois de fin quand le congé est donné. */
export type Bail = {
  /** Dépôt versé à la signature (compte 275), restitué à la fin du bail. */
  readonly depotGarantie: Centimes;
  /** Charges locatives mensuelles (compte 614). */
  readonly chargesMensuelles: Centimes;
  readonly moisSignature: MoisJeu;
  /** Dernier mois du bail (fin du préavis) ; null tant qu'aucun congé n'est donné. */
  readonly moisFin: MoisJeu | null;
};

/** Local acheté à crédit (AE-6) : immobilisation 213 amortie en 2813, plus de loyer. */
export type AchatLocal = {
  readonly prixAchat: Centimes;
  /** Part payée comptant ; le reste est un prêt immobilier. */
  readonly apport: Centimes;
  /** Charges d'entretien mensuelles du catalogue (compte 614). */
  readonly chargesMensuelles: Centimes;
  readonly moisAchat: MoisJeu;
  readonly dureeAmortissementMois: number;
};

export type Atelier = {
  /**
   * 3D-7 : identifiant du local (workshops.id). Il suffixe les écritures propres au local
   * (loyer, charges, énergie, amortissements, restitution du dépôt) pour qu'elles restent
   * distinctes d'un local à l'autre. Obligatoire dès que la société a plusieurs locaux ;
   * absent (un seul local, anciens tests) = identifiants d'avant 3D-7.
   */
  readonly id?: string;
  readonly surfaceM2: number;
  readonly loyerMensuel: Centimes;
  /**
   * 3D-3 : modules posés dans l'atelier (table placed_modules), avec ce que le catalogue en dit.
   * Les postes équipés, le stockage et l'amortissement du matériel en découlent (atelier/effetsPlan).
   */
  readonly modules: readonly ModulePose[];
  /** Soldes 2154 / 2815 du grand livre ; absent = calculé depuis les modules achetés. */
  readonly materiel?: MaterielAtelier;
  /** Absent pour un atelier loué avant AE-5 : loyer seul, pas de dépôt. */
  readonly bail?: Bail;
  /** Présent pour un local acheté (loyerMensuel vaut alors 0, pas de bail). */
  readonly achat?: AchatLocal;
};

/**
 * AE-10 : boutique louée (table points_de_vente), distincte de l'atelier. Bail commercial
 * (loyer, charges, dépôt), des travaux d'agencement (2135, amortis en 28135 ; 24 h réelles
 * depuis le lot T3), puis ouverture. Elle a son propre stock de produits finis, toujours au
 * compte 35.
 */
export type PointDeVente = {
  readonly id: string;
  /** Emplacement du catalogue des bâtiments (catégorie boutique). */
  readonly batimentId: string;
  readonly surfaceM2: number;
  readonly loyerMensuel: Centimes;
  readonly chargesMensuelles: Centimes;
  /** Dépôt versé à la signature (compte 275). */
  readonly depotGarantie: Centimes;
  readonly moisSignature: MoisJeu;
  /** Mois qui contient l'instant d'ouverture : l'amortissement des agencements commence ce mois-là. */
  readonly moisOuverture: MoisJeu;
  /**
   * Instant d'ouverture (heure du jeu, ms) : signature + durée des travaux. Avant, aucune vente.
   * Absent pour une boutique enregistrée avant la migration 0045 : on compare alors au mois.
   */
  readonly ouvertureMs?: number;
  /** Travaux d'agencement immobilisés (2135) et amortissements déjà passés (28135). */
  readonly agencement: {
    readonly valeurBrute: Centimes;
    readonly amortissementsCumules: Centimes;
    readonly dureeAmortissementMois: number;
  };
  /** Effet de l'emplacement (catalogue) : passants par jour. */
  readonly passantsParJour: number;
  /** Passants moyens des boutiques du catalogue : la demande est multipliée par passants / référence. */
  readonly passantsReference: number;
  /** Effet de l'emplacement (catalogue) : points de désirabilité ajoutés chaque mois d'ouverture. */
  readonly bonusDesirabiliteParMois: number;
  /** Stock propre de la boutique ; sa valeur reste au compte 35 de l'entreprise. */
  readonly stock: readonly LigneStockFini[];
};

/** Les quatre axes de l'image d'une marque (ticket « Image perçue », 8 déc. 2026). */
export type AxeImage = "luxe" | "tendance" | "ethique" | "prixBas";

/** Ce que la marque évoque pour le public, chaque axe de 0 à 100. */
export type ImageMarque = Readonly<Record<AxeImage, number>>;

/** Demande et ventes d'un produit sur un mois (vente en ligne et revendeurs, hors boutique). */
export type DisponibiliteProduit = {
  readonly demandees: number;
  readonly servies: number;
  /** Mois de rupture d'affilée (taux de rupture au-dessus du seuil), ce mois compris. */
  readonly moisRupture: number;
};

/** Ticket « Disponibilité » : ce que la clôture d'un mois retient des ruptures de stock. */
export type DisponibiliteMois = {
  readonly mois: number;
  readonly produits: Readonly<Record<string, DisponibiliteProduit>>;
};

export type EtatMarque = {
  readonly notoriete: number;
  readonly desirabilite: number;
  /** Absente tant que la marque n'a rien fait qui lui donne une image : effet nul sur le marché. */
  readonly image?: ImageMarque;
  /**
   * Score ESG de 0 à 100 (ticket « Score ESG »), recalculé au chargement à partir des achats et
   * fabrications des derniers mois ; jamais enregistré tel quel. Absent : rien d'acheté.
   */
  readonly esg?: number;
  /** Ruptures du dernier mois clos : les clients s'en souviennent le mois suivant. */
  readonly disponibilite?: DisponibiliteMois;
  /**
   * Ticket « Réseaux sociaux » : la part de la notoriété gagnée sur les réseaux qui s'efface vite
   * (comprise dans `notoriete`). Absente : 0.
   */
  readonly notorieteReseaux?: number;
};

/** À quoi sert un prêt : le plafond, la durée et la marge dépendent de l'objet (AE-4). */
export type ObjetPret = "tresorerie" | "equipement" | "immobilier";

export type Pret = {
  readonly id: IdPret;
  readonly objet: ObjetPret;
  readonly capitalInitial: Centimes;
  readonly capitalRestant: Centimes;
  readonly tauxAnnuel: number;
  readonly dureeTotaleMois: number;
  readonly moisDebut: MoisJeu;
};

export type LigneStockMatiere = {
  readonly matiere: IdMatiere;
  readonly quantite: number;
  readonly valeurTotale: Centimes;
};

export type LigneStockFini = {
  readonly produit: IdProduit;
  readonly quantite: number;
  readonly valeurTotale: Centimes;
};

/**
 * Prix TTC par canal. AE-10 : le prix boutique est facultatif ; absent, la boutique vend au
 * prix de la vente directe (voir prixBoutique dans boutique/).
 */
export type PrixParCanal = {
  readonly vente_directe: Centimes;
  readonly revendeur: Centimes;
  readonly boutique?: Centimes;
};

/** Nomenclature d'un produit (table products) : ce qu'une pièce consomme. */
export type FicheFabrication = {
  readonly matiere: IdMatiere;
  /** Unités de matière par pièce, avant chute. */
  readonly consommationParPiece: number;
  readonly fournituresParPiece: Centimes;
  readonly tempsStandardMinutes: number;
};

export type ProduitEntreprise = {
  readonly produit: IdProduit;
  readonly qualiteVisee: number;
  readonly prix: PrixParCanal;
  readonly productionMensuelleCible: number;
  /**
   * Nomenclature, obligatoire pour produire en atelier : sans elle, le moteur
   * refuse de produire (erreur explicite) plutôt que d'inventer une pièce à coût nul.
   */
  readonly fabrication?: FicheFabrication;
};

export type Entreprise = {
  readonly id: IdEntreprise;
  readonly nom: string;
  readonly gamme: Gamme;
  readonly etape: EtapeEntreprise;
  /** Compteurs de progression (voir CumulsEtape) ; absents = 0. */
  readonly cumulsEtape?: CumulsEtape;
  readonly proprietaire: Proprietaire;
  readonly statut: StatutEntreprise;
  readonly tresorerie: Centimes;
  readonly stocksMatiere: readonly LigneStockMatiere[];
  readonly stocksFinis: readonly LigneStockFini[];
  readonly salaries: readonly Salarie[];
  /** 3D-7 : locaux de la société (ateliers loués ou achetés), du plus ancien au plus récent ; [] = aucun. */
  readonly ateliers: readonly Atelier[];
  readonly marque: EtatMarque;
  readonly prets: readonly Pret[];
  readonly catalogue: readonly ProduitEntreprise[];
  /** AE-10 : boutiques de l'entreprise (absent = aucune). */
  readonly pointsDeVente?: readonly PointDeVente[];
  /**
   * Ticket « Disponibilité » : clients venus des concurrents en rupture le mois dernier, en
   * pièces par mois et par produit (vente en ligne). Recalculé au chargement, jamais enregistré.
   */
  readonly clientsRecuperes?: Readonly<Record<string, number>>;
  /**
   * Ticket « Affichage urbain » : hausse de fréquentation de chaque boutique (clé : identifiant du
   * point de vente) grâce aux affiches autour, ce mois-ci. 0,2 = 20 % de passants en plus.
   */
  readonly bonusFrequentationBoutiques?: Readonly<Record<string, number>>;
};

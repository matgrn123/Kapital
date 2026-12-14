import type { Centimes } from "../../../noyau/regles/types/primitifs.js";
import type { ObjetPret } from "../../../noyau/regles/types/entreprise.js";

// Contrat commun aux quatre chantiers de la banque (voir fonctionnalites/banque/CONCEPTION.md).
// Ces types sont partagés : on peut AJOUTER un champ facultatif, jamais en renommer ni en retirer.

/** Banque (taux bas, prudente) ou fonds de dette privée (plus cher, accepte plus de risque). */
export type ProfilPreteur = "banque" | "fonds";

/** Note de risque de l'entreprise, de A (très sûre) à E (très risquée). */
export type LettreNote = "A" | "B" | "C" | "D" | "E";

export type FacteurNote = {
  /** Phrase courte pour le joueur, ex. « Endettement élevé ». */
  readonly libelle: string;
  /** Effet sur le score : positif = améliore, négatif = dégrade. */
  readonly effet: number;
};

export type NoteRisque = {
  readonly lettre: LettreNote;
  /** Score de 0 (très risqué) à 100 (très sûr). */
  readonly score: number;
  readonly facteurs: readonly FacteurNote[];
};

/** Comment le capital est remboursé. */
export type ModeRemboursement = "amortissable" | "in_fine";

export type TypeSurete =
  | "caution_dirigeant"
  | "nantissement_fonds"
  | "nantissement_materiel"
  | "gage_stocks"
  | "hypotheque"
  | "garantie_publique";

export type SureteExigee = {
  readonly type: TypeSurete;
  /** true : imposée par le prêteur ; false : facultative, le joueur choisit. */
  readonly obligatoire: boolean;
  /** Baisse du taux annuel si le joueur accepte une sûreté facultative (ratio, ex. 0.004). */
  readonly baisseTaux: number;
  /** Montant garanti par la sûreté. */
  readonly montantCouvert: Centimes;
  /** Coût éventuel (commission de garantie publique, frais d'acte), payé à la signature. */
  readonly cout: Centimes;
};

export type TypeCovenant = "dette_sur_ebe_max" | "dette_sur_fonds_propres_max" | "tresorerie_min";

export type Covenant = {
  readonly type: TypeCovenant;
  /** Seuil : ratio pour les deux premiers, centimes pour tresorerie_min. */
  readonly seuil: number;
};

/** Une offre chiffrée d'un prêteur, prête à signer. */
export type OffrePret = {
  readonly preteurId: string;
  readonly objet: ObjetPret;
  readonly mode: ModeRemboursement;
  readonly montant: Centimes;
  readonly dureeMois: number;
  readonly tauxAnnuel: number;
  readonly mensualite: Centimes;
  /** Somme des intérêts + frais + coût des sûretés. */
  readonly coutTotalCredit: Centimes;
  /** Taux effectif global (ratio annuel), frais et sûretés compris. */
  readonly teg: number;
  readonly suretes: readonly SureteExigee[];
  readonly covenants: readonly Covenant[];
};

/** Contexte qu'un prêteur regarde pour fixer ses sûretés. */
export type ContexteSuretes = {
  readonly profil: ProfilPreteur;
  readonly objet: ObjetPret;
  readonly montant: Centimes;
  readonly dureeMois: number;
  readonly note: NoteRisque;
  /** Valeur du stock, du matériel et des locaux possédés, pour borner ce qui peut être gagé. */
  readonly valeurStocks: Centimes;
  readonly valeurMateriel: Centimes;
  readonly valeurLocauxPossedes: Centimes;
};

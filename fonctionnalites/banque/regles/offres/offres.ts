import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import type { ObjetPret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { EcheancePret } from "../calculs.js";
import { estObjetPret, type ReglesPret } from "../capacite.js";
import { exigencesPourOffre } from "../suretes/exigences.js";
import type {
  ContexteSuretes,
  ModeRemboursement,
  NoteRisque,
  OffrePret,
  SureteExigee,
  TypeSurete,
} from "../types.js";
import { primeApresSuretes, primeSansGarantie } from "../risque.js";
import { calculerTeg, echeancierPret, interetsTotaux } from "./echeancier.js";
import type { FacteurNoteDetaille } from "./note.js";
import { noteAuMoins, type Preteur, type ReglesOffres } from "./regles.js";
import { relationBancaire, type HistoriquePreteur, type RelationBancaire } from "./relation.js";

// Chantier C : les offres des prêteurs pour une demande. Chaque prêteur répond par une offre
// chiffrée (taux détaillé, échéancier, coût total, TEG, sûretés du chantier D) ou par un refus
// motivé qui dit ce qu'il faudrait changer. Fonction pure, montants en centimes.

export const MODES_REMBOURSEMENT: readonly ModeRemboursement[] = ["amortissable", "in_fine"];

export function estModeRemboursement(x: unknown): x is ModeRemboursement {
  return typeof x === "string" && (MODES_REMBOURSEMENT as readonly string[]).includes(x);
}

export type DemandeOffre = {
  readonly objet: ObjetPret;
  readonly montant: Centimes;
  readonly dureeMois: number;
  readonly mode: ModeRemboursement;
};

/** Ce que les prêteurs savent de l'entreprise. */
export type SituationEmprunteur = {
  readonly tresorerie: Centimes;
  /** Capital restant dû de tous les prêts en cours. */
  readonly detteEnCours: Centimes;
  readonly note: NoteRisque;
  readonly valeurStocks: Centimes;
  readonly valeurMateriel: Centimes;
  readonly valeurLocauxPossedes: Centimes;
  readonly historiques?: readonly HistoriquePreteur[];
  /** CAF des mois clos ramenée à un an : ce que l'activité dégage pour rembourser. */
  readonly cafAnnuelle: Centimes;
  /** Échéances mensuelles des prêts en cours. */
  readonly echeancesMensuellesEnCours: Centimes;
  /** Note provisoire (trop peu de mois clos) : les prêteurs jugent sur l'apport, pas sur la CAF. */
  readonly noteProvisoire: boolean;
};

export type LevierNegociation = "taux" | "suretes";

export type NegociationAppliquee = {
  readonly levier: LevierNegociation;
  readonly reussi: boolean;
};

export type OptionsOffre = {
  /** Types des sûretés facultatives acceptées par le joueur. */
  readonly suretesChoisies?: readonly string[];
  /** Résultat de la négociation déjà tentée avec ce prêteur sur cette demande. */
  readonly negociation?: NegociationAppliquee;
};

export type DetailTaux = {
  readonly estr: number;
  readonly margeObjet: number;
  /** Prime de risque, garanties imposées comprises (défaillance de la note × perte en cas de défaut). */
  readonly primeNote: number;
  /** Prime de risque qu'aurait le même prêt sans aucune garantie. */
  readonly primeSansGarantie: number;
  readonly ajustementPreteur: number;
  readonly majorationInFine: number;
  readonly remiseObjetPrefere: number;
  /** Négatif = bonus de fidélité, positif = malus d'incidents. */
  readonly effetRelation: number;
  readonly baisseSuretes: number;
  readonly baisseNegociation: number;
  /** Taux minimal du prêteur : €STR + sa marge plancher. */
  readonly plancher: number;
  readonly plancherAtteint: boolean;
};

export type OffreDetaillee = OffrePret & {
  readonly preteurNom: string;
  readonly profil: Preteur["profil"];
  readonly detailTaux: DetailTaux;
  readonly interets: Centimes;
  readonly fraisDossier: Centimes;
  /** Coût des sûretés obligatoires et des facultatives choisies, payé à la signature. */
  readonly coutSuretes: Centimes;
  /** Ce qui arrive vraiment sur le compte : montant − frais − sûretés. */
  readonly montantRecu: Centimes;
  readonly derniereEcheance: Centimes;
  readonly totalRembourse: Centimes;
  readonly delaiReponseHeures: number;
  readonly echeancier: readonly EcheancePret[];
  readonly relation: RelationBancaire;
  readonly suretesChoisies: readonly TypeSurete[];
  readonly negociation?: NegociationAppliquee;
  /** Dette totale après ce prêt, revérifiée sous verrou à la signature (une autre signature entre-temps la ferait dépasser). */
  readonly plafondEndettement: Centimes;
  /** CAF mensuelle ÷ échéances (en cours + ce prêt) ; null quand le prêteur ne la mesure pas. */
  readonly couvertureEcheances: number | null;
  /** Ce que l'entreprise doit apporter elle-même pour cet investissement (0 : aucun apport exigé). */
  readonly apportExige: Centimes;
};

export type CodeRefusOffre =
  | "objet_non_finance"
  | "in_fine_non_propose"
  | "note_insuffisante"
  | "duree_trop_longue"
  | "montant_trop_eleve"
  | "endettement_excessif"
  | "preteur_inactif"
  | "stock_insuffisant"
  | "apport_insuffisant"
  | "couverture_insuffisante";

export type RefusOffre = {
  readonly preteurId: string;
  readonly preteurNom: string;
  readonly code: CodeRefusOffre;
  /** Pourquoi le prêteur refuse. */
  readonly message: string;
  /** Ce qu'il faudrait changer pour obtenir une offre. */
  readonly conseil: string;
  /** Plus gros montant que ce prêteur accepterait aujourd'hui (si une offre est possible en baissant). */
  readonly montantMaximal?: Centimes;
  readonly dureeMaxMois?: number;
};

export type ReponsePreteur =
  | { readonly statut: "offre"; readonly preteur: Preteur; readonly offre: OffreDetaillee }
  | { readonly statut: "refus"; readonly preteur: Preteur; readonly refus: RefusOffre };

export type EvaluationDemandeOffre =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "objet_invalide" | "mode_invalide" | "montant_invalide" | "duree_hors_bornes"; readonly message: string };

const LIBELLE_OBJET: Readonly<Record<ObjetPret, string>> = {
  tresorerie: "le stock (crédit de stock)",
  equipement: "l'équipement",
  immobilier: "l'immobilier",
};

const pointsTexte = (r: number) =>
  `${(Math.abs(r) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} point${Math.abs(r) * 100 >= 2 ? "s" : ""}`;

/** Ordre dans lequel un prêteur lâche une sûreté obligatoire quand on négocie les garanties. */
export const ORDRE_SURETES_NEGOCIABLES: readonly TypeSurete[] = [
  "caution_dirigeant",
  "hypotheque",
  "nantissement_fonds",
  "nantissement_materiel",
  "gage_stocks",
  "garantie_publique",
];

/** Vérifications communes à tous les prêteurs (objet, mode, montant, durée de l'objet : AE-4). */
export function verifierDemandeOffre(d: {
  readonly objet: unknown;
  readonly montant: unknown;
  readonly dureeMois: unknown;
  readonly mode: unknown;
}, reglesPret: ReglesPret): EvaluationDemandeOffre {
  if (!estObjetPret(d.objet)) {
    return { ok: false, code: "objet_invalide", message: "Objet du prêt inconnu (stock, équipement ou immobilier)." };
  }
  if (!estModeRemboursement(d.mode)) {
    return { ok: false, code: "mode_invalide", message: "Mode de remboursement inconnu (amortissable ou in fine)." };
  }
  if (typeof d.montant !== "number" || !Number.isInteger(d.montant) || d.montant <= 0) {
    return { ok: false, code: "montant_invalide", message: "Le montant doit être un nombre entier de centimes strictement positif." };
  }
  const r = reglesPret.parObjet[d.objet];
  if (typeof d.dureeMois !== "number" || !Number.isInteger(d.dureeMois) || d.dureeMois < r.dureeMinMois || d.dureeMois > r.dureeMaxMois) {
    return {
      ok: false,
      code: "duree_hors_bornes",
      message: `Pour ${LIBELLE_OBJET[d.objet]}, la durée doit être comprise entre ${r.dureeMinMois} et ${r.dureeMaxMois} mois.`,
    };
  }
  return { ok: true };
}

type ContexteOffres = { readonly estrAnnuel: number; readonly reglesPret: ReglesPret; readonly regles: ReglesOffres };

/** Part d'un investissement que l'entreprise doit apporter (0 pour un crédit de stock). */
export function partApportExigee(preteur: Preteur, objet: ObjetPret): number {
  if (objet === "tresorerie") return 0;
  if (objet === "immobilier") return preteur.apport_min_immobilier ?? preteur.apport_min;
  return preteur.apport_min;
}

/**
 * Apport exigé pour un prêt : le prêteur finance au plus (1 − part) du projet ; le reste vient de la
 * trésorerie. Pour un prêt M, projet = M ÷ (1 − part), apport = M × part ÷ (1 − part).
 */
export function apportExige(montant: number, part: number): Centimes {
  if (part <= 0) return centimes(0);
  return centimes(Math.ceil((montant * part) / (1 - part)));
}

/** Capital qu'une échéance mensuelle donnée permet d'emprunter (amortissable : annuité ; in fine : intérêts seuls). */
export function capitalPourEcheance(echeance: number, tauxAnnuel: number, dureeMois: number, mode: ModeRemboursement): Centimes {
  if (echeance <= 0) return centimes(0);
  const r = tauxAnnuel / 12;
  if (mode === "in_fine") return centimes(r > 0 ? Math.floor(echeance / r) : Number.MAX_SAFE_INTEGER);
  if (r <= 0) return centimes(Math.floor(echeance * dureeMois));
  return centimes(Math.floor((echeance * (1 - (1 + r) ** -dureeMois)) / r));
}

/** CAF mensuelle ÷ échéances ; null quand il n'y a rien à couvrir. */
export function couverture(cafAnnuelle: number, echeances: number): number | null {
  if (echeances <= 0) return null;
  return Math.round(((cafAnnuelle / 12) / echeances) * 100) / 100;
}

/** Ce prêteur mesure-t-il la couverture des échéances pour cette entreprise ? */
function mesureCouverture(preteur: Preteur, situation: Pick<SituationEmprunteur, "noteProvisoire">): boolean {
  return preteur.couverture_min > 0 && !situation.noteProvisoire;
}

/** Taux de départ de ce prêteur, avant sûretés, relation et négociation (pour estimer un montant maximal). */
function tauxIndicatif(objet: ObjetPret, mode: ModeRemboursement, lettre: NoteRisque["lettre"], preteur: Preteur, c: ContexteOffres): number {
  const estr = Math.max(c.estrAnnuel, 0);
  const brut =
    estr + c.reglesPret.parObjet[objet].margeSurEstr + primeSansGarantie(lettre, c.regles.risque) + preteur.ajustement_taux +
    (mode === "in_fine" ? c.regles.majorationInFine : 0) - (objet === preteur.objet_prefere ? preteur.remise_objet_prefere : 0);
  return Math.max(brut, estr + preteur.marge_plancher);
}

/**
 * Plus gros montant que ce prêteur accepte aujourd'hui pour cette demande (0 s'il ne la finance pas) :
 * plafonds de l'objet et du prêteur, stock pour un prêteur adossé au stock, apport, et couverture
 * des échéances au taux indicatif.
 */
export function montantMaximalPreteur(
  situation: SituationEmprunteur,
  demande: Pick<DemandeOffre, "objet" | "dureeMois" | "mode">,
  preteur: Preteur,
  contexte: ContexteOffres,
): Centimes {
  const { objet } = demande;
  if (preteur.actif === false || !preteur.objets_finances.includes(objet)) return centimes(0);
  let max = Math.min(contexte.reglesPret.parObjet[objet].plafondMontant, preteur.montant_max_centimes);
  if (preteur.adosse_stocks) max = Math.min(max, Math.floor(situation.valeurStocks * contexte.regles.ratioAdossementStocks));
  const part = partApportExigee(preteur, objet);
  if (part > 0) max = Math.min(max, Math.floor((Math.max(situation.tresorerie, 0) * (1 - part)) / part));
  if (mesureCouverture(preteur, situation)) {
    const echeanceMax = situation.cafAnnuelle / 12 / preteur.couverture_min - situation.echeancesMensuellesEnCours;
    const taux = tauxIndicatif(objet, demande.mode, situation.note.lettre, preteur, contexte);
    max = Math.min(max, capitalPourEcheance(echeanceMax, taux, demande.dureeMois, demande.mode));
  }
  return centimes(Math.max(Math.floor(max), 0));
}

/** Moins bonne note acceptée par ce prêteur pour cet objet. */
export function noteMaxPreteur(preteur: Preteur, objet: ObjetPret): NoteRisque["lettre"] {
  return objet === preteur.objet_prefere && preteur.note_max_objet_prefere ? preteur.note_max_objet_prefere : preteur.note_max;
}

function conseilNote(note: NoteRisque): string {
  const facteurs = note.facteurs as readonly Partial<FacteurNoteDetaille>[];
  const pire = facteurs.filter((f) => (f.effet ?? 0) < 0).sort((a, b) => (a.effet ?? 0) - (b.effet ?? 0))[0];
  if (pire?.conseil) return `Ce qui pèse le plus : ${pire.libelle?.toLowerCase()}, soit ${String(pire.effet).replace("-", "−")} points. ${pire.conseil}`;
  return "Améliore ta note : moins de dette, des bénéfices, pas de découvert.";
}

function refuser(
  preteur: Preteur,
  code: CodeRefusOffre,
  message: string,
  conseil: string,
  extra: Partial<Pick<RefusOffre, "montantMaximal" | "dureeMaxMois">> = {},
): ReponsePreteur {
  return { statut: "refus", preteur, refus: { preteurId: preteur.id, preteurNom: preteur.nom, code, message, conseil, ...extra } };
}

/** Applique une négociation des garanties réussie : la sûreté obligatoire la plus lourde devient facultative. */
export function suretesApresNegociation(suretes: readonly SureteExigee[], negociation?: NegociationAppliquee): readonly SureteExigee[] {
  if (!negociation || negociation.levier !== "suretes" || !negociation.reussi) return suretes;
  const cible = sureteNegociable(suretes);
  if (!cible) return suretes;
  return suretes.map((s) => (s === cible ? { ...s, obligatoire: false } : s));
}

/** La sûreté obligatoire qu'une négociation des garanties ferait tomber (aucune : levier impossible). */
export function sureteNegociable(suretes: readonly SureteExigee[]): SureteExigee | undefined {
  const obligatoires = suretes.filter((s) => s.obligatoire);
  for (const type of ORDRE_SURETES_NEGOCIABLES) {
    const s = obligatoires.find((x) => x.type === type);
    if (s) return s;
  }
  return obligatoires[0];
}

const arrondiTaux = (t: number) => Math.round(t * 1e6) / 1e6 + 0;

/** Frais de dossier : ratio du montant, avec le minimum du prêteur, jamais plus que la part maximale du montant. */
export function fraisDossier(montant: Centimes, preteur: Preteur, partMax: number): Centimes {
  const brut = Math.max(Math.round(montant * preteur.frais_dossier_ratio), preteur.frais_dossier_min_centimes);
  return centimes(Math.min(brut, Math.floor(montant * partMax)));
}

/** La réponse d'un prêteur à une demande : offre chiffrée ou refus motivé. */
export function reponsePreteur(
  demande: DemandeOffre,
  situation: SituationEmprunteur,
  preteur: Preteur,
  contexte: { readonly estrAnnuel: number; readonly reglesPret: ReglesPret; readonly regles: ReglesOffres },
  options: OptionsOffre = {},
): ReponsePreteur {
  const { reglesPret, regles } = contexte;
  const { objet, montant, dureeMois, mode } = demande;
  const lettre = situation.note.lettre;

  if (preteur.actif === false) {
    return refuser(preteur, "preteur_inactif", `${preteur.nom} ne prête plus aux petites sociétés.`, "Choisis un autre prêteur.");
  }
  if (!preteur.objets_finances.includes(objet)) {
    return refuser(preteur, "objet_non_finance", `${preteur.nom} ne finance pas ${LIBELLE_OBJET[objet]}.`, "Choisis un autre prêteur pour cet objet.");
  }
  const noteMax = noteMaxPreteur(preteur, objet);
  // Exception : une banque peut suivre une note un cran plus faible si une garantie publique couvre le prêt.
  const garantiePubliqueImposee =
    !noteAuMoins(lettre, noteMax) && !!preteur.note_max_garantie_publique && noteAuMoins(lettre, preteur.note_max_garantie_publique);
  if (!noteAuMoins(lettre, noteMax) && !garantiePubliqueImposee) {
    return refuser(
      preteur,
      "note_insuffisante",
      `Ta note est ${lettre} ; ${preteur.nom} prête jusqu'à la note ${noteMax}${noteMax !== preteur.note_max ? ` pour ${LIBELLE_OBJET[objet]}` : ""}.`,
      conseilNote(situation.note),
    );
  }
  // Après la note : inutile de proposer l'amortissable à qui serait refusé de toute façon.
  if (mode === "in_fine" && !regles.inFineParObjet[objet]) {
    return refuser(
      preteur,
      "in_fine_non_propose",
      `Aucun prêteur ne fait d'in fine pour ${LIBELLE_OBJET[objet]} : le bien s'use pendant le prêt.`,
      "Choisis le remboursement amortissable.",
    );
  }
  if (mode === "in_fine" && !preteur.in_fine) {
    return refuser(preteur, "in_fine_non_propose", `${preteur.nom} ne prête qu'en amortissable.`, "Choisis le remboursement amortissable pour recevoir son offre.");
  }
  if (dureeMois > preteur.duree_max_mois) {
    return refuser(
      preteur,
      "duree_trop_longue",
      `${preteur.nom} prête sur ${preteur.duree_max_mois} mois au plus.`,
      `Raccourcis la durée à ${preteur.duree_max_mois} mois ou moins.`,
      { dureeMaxMois: preteur.duree_max_mois },
    );
  }
  const maximum = montantMaximalPreteur(situation, demande, preteur, contexte);
  const avecMaximum = (m: Centimes) => (m > 0 ? { montantMaximal: m } : {});
  const plafondMontant = Math.min(reglesPret.parObjet[objet].plafondMontant, preteur.montant_max_centimes);
  if (montant > plafondMontant) {
    return refuser(
      preteur,
      "montant_trop_eleve",
      `${preteur.nom} prête au plus ${eurosTexte(plafondMontant)} pour ${LIBELLE_OBJET[objet]}.`,
      maximum > 0 ? `Demande au plus ${eurosTexte(maximum)}.` : "Ta situation ne lui laisse aucune marge aujourd'hui.",
      avecMaximum(maximum),
    );
  }
  if (preteur.adosse_stocks) {
    const gageable = Math.floor(situation.valeurStocks * regles.ratioAdossementStocks);
    if (montant > gageable) {
      return refuser(
        preteur,
        "stock_insuffisant",
        `${preteur.nom} ne prête que sur ton stock : au plus ${eurosTexte(gageable)}, ce qu'il vaudrait vendu en urgence.`,
        gageable > 0 ? `Demande au plus ${eurosTexte(Math.min(gageable, maximum))}.` : "Sans stock, il ne peut rien te prêter.",
        avecMaximum(maximum),
      );
    }
  }
  const part = partApportExigee(preteur, objet);
  const apport = apportExige(montant, part);
  if (apport > 0 && situation.tresorerie < apport) {
    return refuser(
      preteur,
      "apport_insuffisant",
      `${preteur.nom} finance au plus ${Math.round((1 - part) * 100)} % d'un investissement : pour ce prêt, il te faut ${eurosTexte(apport)} d'apport en trésorerie (tu as ${eurosTexte(Math.max(situation.tresorerie, 0))}).`,
      maximum > 0 ? `Demande au plus ${eurosTexte(maximum)}, ou renforce ta trésorerie (ventes, apport des associés).` : "Renforce ta trésorerie (ventes, apport des associés) avant de revenir.",
      avecMaximum(maximum),
    );
  }

  // Sûretés et covenants du prêteur (chantier D), puis l'effet d'une négociation des garanties.
  const contexteSuretes: ContexteSuretes = {
    profil: preteur.profil,
    objet,
    montant,
    dureeMois,
    note: situation.note,
    valeurStocks: situation.valeurStocks,
    valeurMateriel: situation.valeurMateriel,
    valeurLocauxPossedes: situation.valeurLocauxPossedes,
  };
  const exigences = exigencesPourOffre(contexteSuretes);
  let suretesProposees = exigences.suretes;
  if (garantiePubliqueImposee) {
    if (!suretesProposees.some((x) => x.type === "garantie_publique")) {
      return refuser(
        preteur,
        "note_insuffisante",
        `Ta note est ${lettre} ; ${preteur.nom} prête jusqu'à ${noteMax}, ou ${preteur.note_max_garantie_publique} avec une garantie publique, qui ne couvre pas ${LIBELLE_OBJET[objet]}.`,
        conseilNote(situation.note),
      );
    }
    suretesProposees = suretesProposees.map((x) => (x.type === "garantie_publique" ? { ...x, obligatoire: true, baisseTaux: 0 } : x));
  }
  const suretes = suretesApresNegociation(suretesProposees, options.negociation);
  const choisies = new Set(options.suretesChoisies ?? []);
  const facultativesChoisies = suretes.filter((s) => !s.obligatoire && choisies.has(s.type));
  const retenues = suretes.filter((s) => s.obligatoire || choisies.has(s.type));

  const historique = situation.historiques?.find((h) => h.preteurId === preteur.id);
  const relation = relationBancaire(historique, preteur, regles.relation);

  const estr = Math.max(contexte.estrAnnuel, 0);
  const primeApres = primeApresSuretes(lettre, suretes.filter((x) => x.obligatoire), montant, regles.risque);
  const negoTaux = options.negociation?.levier === "taux" && options.negociation.reussi;
  const detailSansPlancher = {
    estr,
    margeObjet: reglesPret.parObjet[objet].margeSurEstr,
    primeNote: primeApres,
    primeSansGarantie: primeSansGarantie(lettre, regles.risque),
    ajustementPreteur: preteur.ajustement_taux,
    majorationInFine: mode === "in_fine" ? regles.majorationInFine : 0,
    remiseObjetPrefere: objet === preteur.objet_prefere ? preteur.remise_objet_prefere : 0,
    effetRelation: relation.effetTaux,
    // Une sûreté ne peut pas effacer plus que la prime de risque restante.
    baisseSuretes: Math.min(facultativesChoisies.reduce((s, x) => s + Math.max(x.baisseTaux, 0), 0), primeApres),
    baisseNegociation: negoTaux ? preteur.baisse_negociation : 0,
  };
  const d = detailSansPlancher;
  const brut =
    d.estr + d.margeObjet + d.primeNote + d.ajustementPreteur + d.majorationInFine -
    d.remiseObjetPrefere + d.effetRelation - d.baisseSuretes - d.baisseNegociation;
  const plancher = arrondiTaux(estr + preteur.marge_plancher);
  const taux = arrondiTaux(Math.max(brut, plancher));

  const echeancier = echeancierPret(montant, taux, dureeMois, mode);
  const interets = interetsTotaux(echeancier);
  const frais = fraisDossier(montant, preteur, regles.fraisPartMax);
  const coutSuretes = centimes(retenues.reduce((s, x) => s + x.cout, 0));
  const montantRecu = centimes(montant - frais - coutSuretes);
  const totalRembourse = centimes(echeancier.reduce((s, e) => s + e.montant, 0));

  // Examen du dossier : ce prêt est-il remboursable avec ce que l'activité dégage ?
  const echeancesApres = situation.echeancesMensuellesEnCours + echeancier[0]!.montant;
  const couvertureMesuree = mesureCouverture(preteur, situation) ? (couverture(situation.cafAnnuelle, echeancesApres) ?? 0) : null;
  if (couvertureMesuree !== null && couvertureMesuree < preteur.couverture_min) {
    const cafMois = Math.round(situation.cafAnnuelle / 12);
    return refuser(
      preteur,
      "couverture_insuffisante",
      cafMois <= 0
        ? `${preteur.nom} veut que ton activité rembourse le prêt, mais elle ne dégage rien aujourd'hui (CAF de ${eurosTexte(cafMois)} par mois).`
        : `Avec ce prêt, tes échéances (${eurosTexte(echeancesApres)} par mois) seraient couvertes ${couvertureMesuree.toLocaleString("fr-FR")} fois par ce que dégage ton activité (${eurosTexte(cafMois)} par mois) ; ${preteur.nom} exige ${preteur.couverture_min.toLocaleString("fr-FR")} fois.`,
      maximum > 0
        ? `Demande au plus ${eurosTexte(maximum)}, ou allonge la durée pour alléger l'échéance.`
        : "Améliore ta rentabilité ou rembourse une partie de tes prêts avant de revenir.",
      avecMaximum(maximum),
    );
  }

  const offre: OffreDetaillee = {
    preteurId: preteur.id,
    preteurNom: preteur.nom,
    profil: preteur.profil,
    objet,
    mode,
    montant,
    dureeMois,
    tauxAnnuel: taux,
    mensualite: echeancier[0]!.montant,
    derniereEcheance: echeancier[echeancier.length - 1]!.montant,
    coutTotalCredit: centimes(interets + frais + coutSuretes),
    teg: calculerTeg(montantRecu, echeancier),
    suretes,
    covenants: exigences.covenants,
    detailTaux: { ...detailSansPlancher, plancher, plancherAtteint: brut <= plancher },
    interets,
    fraisDossier: frais,
    coutSuretes,
    montantRecu,
    totalRembourse,
    delaiReponseHeures: preteur.delai_reponse_heures,
    echeancier,
    relation,
    suretesChoisies: facultativesChoisies.map((s) => s.type),
    ...(options.negociation ? { negociation: options.negociation } : {}),
    plafondEndettement: centimes(situation.detteEnCours + montant),
    couvertureEcheances: couvertureMesuree,
    apportExige: apport,
  };
  return { statut: "offre", preteur, offre };
}

/** Les réponses de tous les prêteurs, dans l'ordre du catalogue. */
export function reponsesPreteurs(
  demande: DemandeOffre,
  situation: SituationEmprunteur,
  preteurs: readonly Preteur[],
  contexte: { readonly estrAnnuel: number; readonly reglesPret: ReglesPret; readonly regles: ReglesOffres },
  options: Readonly<Record<string, OptionsOffre>> = {},
): readonly ReponsePreteur[] {
  return preteurs.filter((p) => p.actif !== false).map((p) => reponsePreteur(demande, situation, p, contexte, options[p.id]));
}

/** La meilleure offre : coût total le plus bas, puis TEG le plus bas. Aucune si tous refusent. */
export function meilleureOffre(reponses: readonly ReponsePreteur[]): OffreDetaillee | undefined {
  const offres = reponses.flatMap((r) => (r.statut === "offre" ? [r.offre] : []));
  return [...offres].sort(
    (a, b) => a.coutTotalCredit - b.coutTotalCredit || a.teg - b.teg || a.preteurId.localeCompare(b.preteurId),
  )[0];
}

/** Phrase courte sur la baisse de taux d'une sûreté ou d'une négociation, ex. « 0,4 point ». */
export function ecartTauxTexte(r: number): string {
  return pointsTexte(r);
}

/** Instant (ms) à partir duquel l'offre de ce prêteur peut être signée : dépôt de la demande + son délai. */
export function instantSignaturePossible(demandeCreeLeMs: number, preteur: Pick<Preteur, "delai_reponse_heures">): number {
  return demandeCreeLeMs + Math.round(preteur.delai_reponse_heures * 3_600_000);
}

import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import type { ObjetPret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { EcheancePret } from "../calculs.js";
import { capaciteEmprunt, estObjetPret, type ReglesPret } from "../capacite.js";
import { exigencesPourOffre } from "../suretes/exigences.js";
import type {
  ContexteSuretes,
  ModeRemboursement,
  NoteRisque,
  OffrePret,
  SureteExigee,
  TypeSurete,
} from "../types.js";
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
  readonly primeNote: number;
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
  /** Plafond d'endettement de ce prêteur (pour la revérification sous verrou à la signature). */
  readonly plafondEndettement: Centimes;
};

export type CodeRefusOffre =
  | "objet_non_finance"
  | "in_fine_non_propose"
  | "note_insuffisante"
  | "duree_trop_longue"
  | "montant_trop_eleve"
  | "endettement_excessif";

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
  tresorerie: "la trésorerie",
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
    return { ok: false, code: "objet_invalide", message: "Objet du prêt inconnu (trésorerie, équipement ou immobilier)." };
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

/** Plafond d'endettement de ce prêteur : celui d'AE-4 multiplié par sa tolérance. */
export function plafondEndettementPreteur(
  situation: Pick<SituationEmprunteur, "tresorerie" | "detteEnCours">,
  objet: ObjetPret,
  preteur: Preteur,
  reglesPret: ReglesPret,
): Centimes {
  const base = capaciteEmprunt(situation, objet, reglesPret).plafondEndettement;
  return centimes(Math.round(base * preteur.tolerance_endettement));
}

/** Plus gros montant que ce prêteur accepte aujourd'hui pour cet objet (0 s'il ne finance pas l'objet). */
export function montantMaximalPreteur(
  situation: Pick<SituationEmprunteur, "tresorerie" | "detteEnCours">,
  objet: ObjetPret,
  preteur: Preteur,
  reglesPret: ReglesPret,
): Centimes {
  if (!preteur.objets_finances.includes(objet)) return centimes(0);
  const marge = Math.max(plafondEndettementPreteur(situation, objet, preteur, reglesPret) - situation.detteEnCours, 0);
  return centimes(Math.min(reglesPret.parObjet[objet].plafondMontant, preteur.montant_max_centimes, marge));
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

  if (!preteur.objets_finances.includes(objet)) {
    return refuser(preteur, "objet_non_finance", `${preteur.nom} ne finance pas ${LIBELLE_OBJET[objet]}.`, "Choisis un autre prêteur pour cet objet.");
  }
  const noteMax = noteMaxPreteur(preteur, objet);
  if (!noteAuMoins(lettre, noteMax)) {
    return refuser(
      preteur,
      "note_insuffisante",
      `Ta note est ${lettre} ; ${preteur.nom} prête jusqu'à la note ${noteMax}${noteMax !== preteur.note_max ? ` pour ${LIBELLE_OBJET[objet]}` : ""}.`,
      conseilNote(situation.note),
    );
  }
  // Après la note : inutile de proposer l'amortissable à qui serait refusé de toute façon.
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
  const maximum = montantMaximalPreteur(situation, objet, preteur, reglesPret);
  const plafondMontant = Math.min(reglesPret.parObjet[objet].plafondMontant, preteur.montant_max_centimes);
  if (montant > plafondMontant) {
    return refuser(
      preteur,
      "montant_trop_eleve",
      `${preteur.nom} prête au plus ${eurosTexte(plafondMontant)} pour ${LIBELLE_OBJET[objet]}.`,
      maximum > 0 ? `Demande au plus ${eurosTexte(maximum)}.` : "Ton endettement actuel ne lui laisse aucune marge.",
      maximum > 0 ? { montantMaximal: maximum } : {},
    );
  }
  const plafondEndettement = plafondEndettementPreteur(situation, objet, preteur, reglesPret);
  if (situation.detteEnCours + montant > plafondEndettement) {
    return refuser(
      preteur,
      "endettement_excessif",
      `Après ce prêt, ta dette (${eurosTexte(situation.detteEnCours + montant)}) dépasserait ce que ${preteur.nom} accepte : ${eurosTexte(plafondEndettement)}, calculé sur ta trésorerie.`,
      maximum > 0
        ? `Demande au plus ${eurosTexte(maximum)}, ou augmente ta trésorerie avant de revenir.`
        : "Augmente ta trésorerie ou rembourse une partie de ta dette avant de revenir.",
      maximum > 0 ? { montantMaximal: maximum } : {},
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
  const suretes = suretesApresNegociation(exigences.suretes, options.negociation);
  const choisies = new Set(options.suretesChoisies ?? []);
  const facultativesChoisies = suretes.filter((s) => !s.obligatoire && choisies.has(s.type));
  const retenues = suretes.filter((s) => s.obligatoire || choisies.has(s.type));

  const historique = situation.historiques?.find((h) => h.preteurId === preteur.id);
  const relation = relationBancaire(historique, preteur, regles.relation);

  const estr = Math.max(contexte.estrAnnuel, 0);
  const negoTaux = options.negociation?.levier === "taux" && options.negociation.reussi;
  const detailSansPlancher = {
    estr,
    margeObjet: reglesPret.parObjet[objet].margeSurEstr,
    primeNote: regles.note.primes[lettre],
    ajustementPreteur: preteur.ajustement_taux,
    majorationInFine: mode === "in_fine" ? regles.majorationInFine : 0,
    remiseObjetPrefere: objet === preteur.objet_prefere ? preteur.remise_objet_prefere : 0,
    effetRelation: relation.effetTaux,
    baisseSuretes: facultativesChoisies.reduce((s, x) => s + Math.max(x.baisseTaux, 0), 0),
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
    plafondEndettement,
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
  return preteurs.map((p) => reponsePreteur(demande, situation, p, contexte, options[p.id]));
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

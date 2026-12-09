import type { Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { FacteurNote, LettreNote, NoteRisque } from "../types.js";
import type { ReglesNote } from "./regles.js";

// Chantier C : note de risque A à E. Score de 0 à 100 = base + cinq facteurs bornés, chacun
// expliqué au joueur (libellé, effet en points, conseil s'il pèse).

export type EntreesNote = {
  /** Capital restant dû de tous les prêts en cours. */
  readonly dette: Centimes;
  /** Capitaux propres (capital, réserves, résultat cumulé). */
  readonly fondsPropres: Centimes;
  readonly chiffreAffaires12Mois: Centimes;
  readonly resultat12Mois: Centimes;
  /** Mois écoulés depuis la première écriture de l'entreprise. */
  readonly ancienneteMois: number;
  readonly moisDecouvertConsecutifs: number;
  /** Incidents de paiement d'échéances (produits par le chantier B). Absent = 0. */
  readonly incidentsPaiement?: number;
};

export type CleFacteurNote = "endettement" | "rentabilite" | "anciennete" | "decouverts" | "incidents";

export type FacteurNoteDetaille = FacteurNote & {
  readonly cle: CleFacteurNote;
  /** Ce qu'il faudrait changer pour améliorer ce facteur (présent quand il pèse). */
  readonly conseil?: string;
};

export type NoteRisqueDetaillee = Omit<NoteRisque, "facteurs"> & {
  readonly facteurs: readonly FacteurNoteDetaille[];
  /** Points manquants pour la lettre au-dessus (absent pour A). */
  readonly pointsPourLettreSuivante?: number;
};

const pourcentTexte = (r: number) => `${Math.round(r * 100).toLocaleString("fr-FR")} %`;
const ratioTexte = (r: number) => r.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const borne = (x: number, min: number, max: number) => Math.min(Math.max(x, min), max);
/** Arrondi qui ne produit jamais « -0 ». */
const arrondi = (x: number) => Math.round(x) + 0;

function facteurEndettement(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const max = r.pointsEndettementMax;
  if (e.dette <= 0) return { cle: "endettement", libelle: "Aucune dette en cours", effet: arrondi(max) };
  const conseil = "Rembourse une partie de ta dette ou renforce tes fonds propres (bénéfices gardés dans l'entreprise).";
  if (e.fondsPropres <= 0) {
    return { cle: "endettement", libelle: "Fonds propres négatifs : ta dette n'est pas couverte", effet: arrondi(-max), conseil };
  }
  const ratio = e.dette / e.fondsPropres;
  if (ratio <= r.endettementRatioSain) {
    return {
      cle: "endettement",
      libelle: `Endettement raisonnable (dette = ${ratioTexte(ratio)} fois tes fonds propres)`,
      effet: arrondi(max * (1 - ratio / r.endettementRatioSain)),
    };
  }
  const part = borne((ratio - r.endettementRatioSain) / (r.endettementRatioDanger - r.endettementRatioSain), 0, 1);
  return {
    cle: "endettement",
    libelle: `Endettement élevé (dette = ${ratioTexte(ratio)} fois tes fonds propres)`,
    effet: arrondi(-max * part),
    conseil,
  };
}

function facteurRentabilite(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  if (e.chiffreAffaires12Mois <= 0) {
    return {
      cle: "rentabilite",
      libelle: "Pas encore de chiffre d'affaires sur 12 mois",
      effet: arrondi(-r.pointsSansChiffreAffaires),
      conseil: "Tes premières ventes montreront au prêteur que ton activité tient.",
    };
  }
  const marge = e.resultat12Mois / e.chiffreAffaires12Mois;
  const effet = arrondi(r.pointsRentabiliteMax * borne(marge / r.rentabiliteMargePleine, -1, 1));
  if (marge >= 0) {
    return { cle: "rentabilite", libelle: `Rentable (marge nette de ${pourcentTexte(marge)} sur 12 mois)`, effet };
  }
  return {
    cle: "rentabilite",
    libelle: `En perte (marge nette de ${pourcentTexte(marge)} sur 12 mois)`,
    effet,
    conseil: "Vends plus ou réduis tes charges pour dégager un bénéfice.",
  };
}

function facteurAnciennete(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const mois = Math.max(Math.trunc(e.ancienneteMois), 0);
  const effet = arrondi(r.pointsAncienneteMax * (2 * Math.min(mois / r.ancienneteMoisPleine, 1) - 1));
  const duree = `${mois} mois d'activité`;
  if (effet >= 0) return { cle: "anciennete", libelle: `Entreprise installée (${duree})`, effet };
  return {
    cle: "anciennete",
    libelle: `Entreprise jeune (${duree})`,
    effet,
    conseil: `Le temps joue pour toi : ce facteur devient neutre à ${r.ancienneteMoisPleine / 2} mois et positif ensuite.`,
  };
}

function facteurDecouverts(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const n = Math.max(Math.trunc(e.moisDecouvertConsecutifs), 0);
  if (n === 0) return { cle: "decouverts", libelle: "Pas de découvert en cours", effet: 0 };
  return {
    cle: "decouverts",
    libelle: `${n} mois de découvert d'affilée`,
    effet: arrondi(-Math.min(n * r.pointsParMoisDecouvert, r.pointsDecouvertMax)),
    conseil: "Repasse ta trésorerie au-dessus de zéro avant la fin du mois.",
  };
}

function facteurIncidents(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const n = Math.max(Math.trunc(e.incidentsPaiement ?? 0), 0);
  if (n === 0) return { cle: "incidents", libelle: "Aucun incident de paiement", effet: 0 };
  return {
    cle: "incidents",
    libelle: `${n} incident${n > 1 ? "s" : ""} de paiement`,
    effet: arrondi(-Math.min(n * r.pointsParIncident, r.pointsIncidentsMax)),
    conseil: "Paie tes prochaines échéances à l'heure : un incident pèse longtemps.",
  };
}

export function lettreDepuisScore(score: number, r: ReglesNote): LettreNote {
  if (score >= r.seuils.A) return "A";
  if (score >= r.seuils.B) return "B";
  if (score >= r.seuils.C) return "C";
  if (score >= r.seuils.D) return "D";
  return "E";
}

const SEUIL_SUIVANT: Readonly<Record<LettreNote, "A" | "B" | "C" | "D" | null>> = {
  A: null,
  B: "A",
  C: "B",
  D: "C",
  E: "D",
};

/** Note de risque de l'entreprise, avec les facteurs qui l'expliquent (du plus pénalisant au plus favorable). */
export function noteRisque(e: EntreesNote, r: ReglesNote): NoteRisqueDetaillee {
  const facteurs = [
    facteurEndettement(e, r),
    facteurRentabilite(e, r),
    facteurAnciennete(e, r),
    facteurDecouverts(e, r),
    facteurIncidents(e, r),
  ];
  const brut = r.scoreBase + facteurs.reduce((s, f) => s + f.effet, 0);
  const score = arrondi(borne(brut, 0, 100));
  const lettre = lettreDepuisScore(score, r);
  const suivante = SEUIL_SUIVANT[lettre];
  const tries = [...facteurs].sort((a, b) => a.effet - b.effet);
  return {
    lettre,
    score,
    facteurs: tries,
    ...(suivante ? { pointsPourLettreSuivante: r.seuils[suivante] - score } : {}),
  };
}

/** Santé d'une note, pour la couleur et le mot qui l'accompagne (CONCEPTION.md, section 1). */
export type SanteNote = { readonly ton: "bon" | "alerte" | "critique"; readonly mot: "sain" | "à surveiller" | "dangereux" };

export function santeNote(lettre: LettreNote): SanteNote {
  if (lettre === "A" || lettre === "B") return { ton: "bon", mot: "sain" };
  if (lettre === "C") return { ton: "alerte", mot: "à surveiller" };
  return { ton: "critique", mot: "dangereux" };
}

/** Phrase courte qui dit ce que la note signifie pour le joueur. */
export function phraseNote(lettre: LettreNote): string {
  switch (lettre) {
    case "A":
      return "Excellent dossier : tous les prêteurs te veulent, aux meilleurs taux.";
    case "B":
      return "Bon dossier : toutes les banques te prêtent.";
    case "C":
      return "Dossier correct : la plupart des banques suivent, avec une prime de risque.";
    case "D":
      return "Dossier fragile : les banques hésitent, les fonds prêtent plus cher.";
    case "E":
      return "Dossier très risqué : seul un fonds de dernier recours prête encore.";
  }
}

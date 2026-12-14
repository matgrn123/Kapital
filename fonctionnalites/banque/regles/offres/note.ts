import type { Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { FacteurNote, LettreNote, NoteRisque } from "../types.js";
import type { ReglesNote } from "./regles.js";

// Note de risque A à E (decisions/E-note-financements.md), calquée sur la cotation Banque de France :
// score de 0 à 100 = base + quatre axes (rentabilité, capacité de remboursement, solvabilité,
// liquidité) + malus de comportement (découverts, impayés), chacun expliqué au joueur. Puis des
// verrous : un signal grave (comptes trop récents, fonds propres entamés, CAF négative, impayés)
// plafonne la lettre quel que soit le score.

export type EntreesNote = {
  /** Capital restant dû de tous les prêts en cours. */
  readonly dette: Centimes;
  /** Capitaux propres (capital, réserves, résultat cumulé). */
  readonly fondsPropres: Centimes;
  /** Capital social apporté (compte 101). */
  readonly capitalSocial: Centimes;
  readonly tresorerie: Centimes;
  /** Chiffre d'affaires, EBE et CAF des mois clos (12 au plus), ramenés à un an. */
  readonly chiffreAffaires12Mois: Centimes;
  readonly ebe12Mois: Centimes;
  readonly caf12Mois: Centimes;
  /** Charges courantes d'un mois moyen (hors amortissements), sur les mois clos. */
  readonly chargesMensuelles: Centimes;
  /** Mois de comptes clos depuis la création. */
  readonly moisClos: number;
  readonly moisDecouvertConsecutifs: number;
  /** Impayés d'échéances en cours (chantier B). Absent = 0. */
  readonly incidentsPaiement?: number;
};

export type CleFacteurNote = "rentabilite" | "capacite" | "endettement" | "liquidite" | "decouverts" | "incidents";

export type FacteurNoteDetaille = FacteurNote & {
  readonly cle: CleFacteurNote;
  /** Ce qu'il faudrait changer pour améliorer ce facteur (présent quand il pèse). */
  readonly conseil?: string;
};

export type CleVerrouNote =
  | "provisoire"
  | "jeune"
  | "demi_capital"
  | "fonds_propres_negatifs"
  | "caf_negative"
  | "incident"
  | "incidents_multiples";

/** Un signal grave qui plafonne la lettre, quel que soit le score. */
export type VerrouNote = {
  readonly cle: CleVerrouNote;
  /** Meilleure lettre possible tant que le signal dure. */
  readonly lettreMax: LettreNote;
  readonly libelle: string;
  readonly conseil: string;
};

export type NoteRisqueDetaillee = Omit<NoteRisque, "facteurs"> & {
  readonly facteurs: readonly FacteurNoteDetaille[];
  /** Verrous actifs (vide : la lettre vient du score seul). */
  readonly verrous: readonly VerrouNote[];
  /** Trop peu de mois clos pour une vraie note (cote « 0 » de la Banque de France). */
  readonly provisoire: boolean;
  /** Points manquants pour la lettre au-dessus (absent pour A, ou quand un verrou fixe la lettre). */
  readonly pointsPourLettreSuivante?: number;
};

const pourcentTexte = (r: number) => `${Math.round(r * 100).toLocaleString("fr-FR")} %`;
const ratioTexte = (r: number) => r.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const borne = (x: number, min: number, max: number) => Math.min(Math.max(x, min), max);
/** Arrondi qui ne produit jamais « -0 ». */
const arrondi = (x: number) => Math.round(x) + 0;
const LETTRES: readonly LettreNote[] = ["A", "B", "C", "D", "E"];
const lettreDeRang = (rang: number): LettreNote => LETTRES[borne(Math.trunc(rang), 0, 4)]!;

function facteurRentabilite(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  if (e.chiffreAffaires12Mois <= 0) {
    return {
      cle: "rentabilite",
      libelle: "Pas encore de chiffre d'affaires",
      effet: arrondi(-r.pointsSansChiffreAffaires),
      conseil: "Tes premières ventes montreront au prêteur que ton activité tient.",
    };
  }
  const marge = e.ebe12Mois / e.chiffreAffaires12Mois;
  const effet = arrondi(r.pointsRentabiliteMax * borne(marge / r.rentabiliteMargePleine, -1, 1));
  if (marge >= 0) {
    return { cle: "rentabilite", libelle: `Rentabilité : l'activité dégage ${pourcentTexte(marge)} de ses ventes (EBE)`, effet };
  }
  return {
    cle: "rentabilite",
    libelle: `Rentabilité : l'activité perd ${pourcentTexte(-marge)} de ses ventes (EBE)`,
    effet,
    conseil: "Vends plus cher, vends plus ou réduis tes charges pour que l'activité gagne de l'argent.",
  };
}

function facteurCapacite(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const max = r.pointsCapaciteMax;
  if (e.dette <= 0) return { cle: "capacite", libelle: "Capacité de remboursement : aucune dette à rembourser", effet: arrondi(max) };
  const conseil = "Dégage plus de bénéfices (ta CAF) ou rembourse une partie de ta dette.";
  if (e.caf12Mois <= 0) {
    return {
      cle: "capacite",
      libelle: "Capacité de remboursement : ton activité ne dégage rien pour rembourser (CAF nulle ou négative)",
      effet: arrondi(-max),
      conseil,
    };
  }
  const annees = e.dette / e.caf12Mois;
  const libelle = `Capacité de remboursement : ${ratioTexte(annees)} an${annees >= 2 ? "s" : ""} de CAF pour rembourser ta dette`;
  let part: number;
  if (annees <= r.capaciteAnneesSaine) part = 1;
  else if (annees <= r.capaciteAnneesNeutre) part = (r.capaciteAnneesNeutre - annees) / (r.capaciteAnneesNeutre - r.capaciteAnneesSaine);
  else part = -borne((annees - r.capaciteAnneesNeutre) / (r.capaciteAnneesDanger - r.capaciteAnneesNeutre), 0, 1);
  const effet = arrondi(max * part);
  return effet < 0 ? { cle: "capacite", libelle, effet, conseil } : { cle: "capacite", libelle, effet };
}

function facteurEndettement(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const max = r.pointsEndettementMax;
  if (e.dette <= 0) return { cle: "endettement", libelle: "Solvabilité : aucune dette", effet: arrondi(max) };
  const conseil = "Rembourse une partie de ta dette ou renforce tes fonds propres (bénéfices gardés dans l'entreprise, apport).";
  if (e.fondsPropres <= 0) {
    return { cle: "endettement", libelle: "Solvabilité : fonds propres négatifs, ta dette n'est pas couverte", effet: arrondi(-max), conseil };
  }
  const ratio = e.dette / e.fondsPropres;
  if (ratio <= r.endettementRatioSain) {
    return {
      cle: "endettement",
      libelle: `Solvabilité : dette = ${ratioTexte(ratio)} fois tes fonds propres`,
      effet: arrondi(max * (1 - ratio / r.endettementRatioSain)),
    };
  }
  const part = borne((ratio - r.endettementRatioSain) / (r.endettementRatioDanger - r.endettementRatioSain), 0, 1);
  return {
    cle: "endettement",
    libelle: `Solvabilité : dette = ${ratioTexte(ratio)} fois tes fonds propres`,
    effet: arrondi(-max * part),
    conseil,
  };
}

function facteurLiquidite(e: EntreesNote, r: ReglesNote): FacteurNoteDetaille {
  const max = r.pointsLiquiditeMax;
  const conseil = "Garde au moins un mois de charges en banque : stock plus léger, clients payés plus vite, ou apport.";
  if (e.tresorerie < 0) return { cle: "liquidite", libelle: "Liquidité : ton compte est à découvert", effet: arrondi(-max), conseil };
  if (e.chargesMensuelles <= 0) {
    return e.tresorerie > 0
      ? { cle: "liquidite", libelle: "Liquidité : de la trésorerie et pas encore de charges", effet: arrondi(max) }
      : { cle: "liquidite", libelle: "Liquidité : trésorerie vide", effet: arrondi(-max), conseil };
  }
  const mois = e.tresorerie / e.chargesMensuelles;
  const n = r.liquiditeMoisNeutre;
  const part = mois <= n ? mois / n - 1 : borne((mois - n) / (r.liquiditeMoisPleine - n), 0, 1);
  const effet = arrondi(max * part);
  const libelle = `Liquidité : ${ratioTexte(mois)} mois de charges d'avance`;
  return effet < 0 ? { cle: "liquidite", libelle, effet, conseil } : { cle: "liquidite", libelle, effet };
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
  if (n === 0) return { cle: "incidents", libelle: "Aucun impayé", effet: 0 };
  return {
    cle: "incidents",
    libelle: `${n} échéance${n > 1 ? "s" : ""} impayée${n > 1 ? "s" : ""}`,
    effet: arrondi(-Math.min(n * r.pointsParIncident, r.pointsIncidentsMax)),
    conseil: "Paie tes prochaines échéances à l'heure : chacune efface un impayé.",
  };
}

/** Les verrous actifs, du plus sévère au moins sévère. */
export function verrousNote(e: EntreesNote, r: ReglesNote): readonly VerrouNote[] {
  const v: VerrouNote[] = [];
  const mois = Math.max(Math.trunc(e.moisClos), 0);
  const vr = r.verrous;
  if (mois < vr.moisProvisoire) {
    v.push({
      cle: "provisoire",
      lettreMax: lettreDeRang(vr.rangProvisoire),
      libelle: `Note provisoire : ${mois} mois de comptes clos sur ${vr.moisProvisoire}`,
      conseil: `Les prêteurs attendent ${vr.moisProvisoire} mois de comptes avant de te juger vraiment.`,
    });
  } else if (mois < vr.moisJeune) {
    v.push({
      cle: "jeune",
      lettreMax: lettreDeRang(vr.rangJeune),
      libelle: `Entreprise jeune : ${mois} mois de comptes clos sur ${vr.moisJeune}`,
      conseil: `Un premier exercice complet (${vr.moisJeune} mois) ouvre la meilleure note.`,
    });
  }
  if (e.fondsPropres < 0) {
    v.push({
      cle: "fonds_propres_negatifs",
      lettreMax: lettreDeRang(vr.rangFondsPropresNegatifs),
      libelle: "Fonds propres négatifs : les pertes ont dépassé tout l'argent apporté",
      conseil: "Un apport des associés ou des bénéfices gardés dans l'entreprise remettent les fonds propres au-dessus de zéro.",
    });
  } else if (e.capitalSocial > 0 && e.fondsPropres * 2 < e.capitalSocial) {
    v.push({
      cle: "demi_capital",
      lettreMax: lettreDeRang(vr.rangDemiCapital),
      libelle: "Fonds propres sous la moitié du capital : en droit, les associés doivent décider de continuer",
      conseil: "Reconstitue les fonds propres (bénéfices, apport) au-dessus de la moitié du capital.",
    });
  }
  if (mois > 0 && e.caf12Mois < 0) {
    v.push({
      cle: "caf_negative",
      lettreMax: lettreDeRang(vr.rangCafNegative),
      libelle: "CAF négative : l'activité consomme de l'argent au lieu d'en produire",
      conseil: "Ramène l'activité au point mort avant d'emprunter : un prêt ne règle pas des pertes.",
    });
  }
  const impayes = Math.max(Math.trunc(e.incidentsPaiement ?? 0), 0);
  if (impayes >= vr.incidentsMultiples) {
    v.push({
      cle: "incidents_multiples",
      lettreMax: lettreDeRang(vr.rangIncidentsMultiples),
      libelle: `${impayes} échéances impayées`,
      conseil: "Paie tes échéances à l'heure : chaque échéance payée efface un impayé.",
    });
  } else if (impayes > 0) {
    v.push({
      cle: "incident",
      lettreMax: lettreDeRang(vr.rangIncident),
      libelle: "Une échéance impayée",
      conseil: "Paie ta prochaine échéance à l'heure pour effacer l'impayé.",
    });
  }
  return v.sort((a, b) => LETTRES.indexOf(b.lettreMax) - LETTRES.indexOf(a.lettreMax));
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

/** Note de risque de l'entreprise, avec les facteurs qui l'expliquent (du plus pénalisant au plus favorable) et ses verrous. */
export function noteRisque(e: EntreesNote, r: ReglesNote): NoteRisqueDetaillee {
  const facteurs = [
    facteurRentabilite(e, r),
    facteurCapacite(e, r),
    facteurEndettement(e, r),
    facteurLiquidite(e, r),
    facteurDecouverts(e, r),
    facteurIncidents(e, r),
  ];
  const brut = r.scoreBase + facteurs.reduce((s, f) => s + f.effet, 0);
  const score = arrondi(borne(brut, 0, 100));
  const lettreScore = lettreDepuisScore(score, r);
  const verrous = verrousNote(e, r);
  const plafond = verrous[0]?.lettreMax;
  const lettre = plafond !== undefined && LETTRES.indexOf(plafond) > LETTRES.indexOf(lettreScore) ? plafond : lettreScore;
  const suivante = SEUIL_SUIVANT[lettre];
  // Un verrou qui fixe la lettre (ou qui empêche la suivante) rend « encore n points » trompeur.
  const suivanteBloquee = plafond !== undefined && LETTRES.indexOf(plafond) >= LETTRES.indexOf(lettre);
  const tries = [...facteurs].sort((a, b) => a.effet - b.effet);
  return {
    lettre,
    score,
    facteurs: tries,
    verrous,
    provisoire: verrous.some((v) => v.cle === "provisoire"),
    ...(suivante && !suivanteBloquee ? { pointsPourLettreSuivante: r.seuils[suivante] - score } : {}),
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

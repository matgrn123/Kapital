import type { ObjetPret, Pret } from "../../../../noyau/regles/types/entreprise.js";
import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import { genererEcheancier } from "../calculs.js";
import type { ReglesPret } from "../capacite.js";
import type { NatureProjet, ReglesBesoin } from "./regles.js";

// Chantier D : « De combien ai-je besoin, pour quoi, et avec quel outil ? ». Fonctions pures.
// Méthode (decisions/D-besoin-garanties.md) :
//   1. rythme courant = moyenne des encaissements et décaissements d'exploitation des derniers
//      mois clos, lus dans le grand livre (hors emprunts, apports et investissements) ;
//   2. plan 12 mois = trésorerie + rythme − échéances connues des prêts − projets du joueur ;
//   3. besoin = ce qu'il faut pour que la trésorerie ne passe jamais sous le coussin de sécurité ;
//   4. conseil = le bon prêt pour chaque morceau du besoin (long pour le long, court pour le court).
// Montants en centimes (nombres entiers).

// ------------------------------------------------------------------ Historique des flux

/** Une ligne du grand livre (table ledger_entries). */
export type LigneFluxBesoin = {
  readonly ecritureId: string;
  readonly mois: number;
  readonly compte: string;
  readonly sens: "debit" | "credit";
  readonly montant: number;
};

export type FluxMensuelBesoin = {
  readonly mois: number;
  /** Entrées d'argent d'exploitation sur le compte 512. */
  readonly encaissements: number;
  /** Sorties d'argent d'exploitation sur le compte 512 (positif). */
  readonly decaissements: number;
  /** Chiffre d'affaires hors taxes (707). */
  readonly chiffreAffairesHt: number;
};

/** Emprunts (16x), capital (101), compte courant (455) : du financement, pas de l'exploitation. */
const estFinancement = (c: string) => c.startsWith("16") || c === "101" || c === "455";
/** Immobilisations et dépôts (classe 2) : des investissements ponctuels. */
const estInvestissement = (c: string) => c.startsWith("2");

/**
 * Flux d'exploitation des `nbMois` derniers mois clos (avant `moisCourant`), à partir du premier
 * mois où l'entreprise a une écriture. Une écriture qui touche un emprunt, le capital ou une
 * immobilisation est écartée : ces flux sont projetés à part (échéancier, projets).
 */
export function fluxMensuelsBesoin(
  lignes: readonly LigneFluxBesoin[],
  moisCourant: number,
  nbMois: number,
): readonly FluxMensuelBesoin[] {
  if (lignes.length === 0) return [];
  const premierMois = lignes.reduce((m, l) => Math.min(m, l.mois), Number.POSITIVE_INFINITY);
  const debut = Math.max(premierMois, moisCourant - nbMois);
  const parEcriture = new Map<string, LigneFluxBesoin[]>();
  for (const l of lignes) {
    if (l.mois < debut || l.mois >= moisCourant) continue;
    const e = parEcriture.get(l.ecritureId);
    if (e) e.push(l);
    else parEcriture.set(l.ecritureId, [l]);
  }
  const parMois = new Map<number, { enc: number; dec: number; ca: number }>();
  for (let m = debut; m < moisCourant; m++) parMois.set(m, { enc: 0, dec: 0, ca: 0 });
  for (const lignesEcriture of parEcriture.values()) {
    const mois = lignesEcriture[0]!.mois;
    const cumul = parMois.get(mois)!;
    for (const l of lignesEcriture) {
      if (l.compte === "707") cumul.ca += l.sens === "credit" ? l.montant : -l.montant;
    }
    if (lignesEcriture.some((l) => estFinancement(l.compte) || estInvestissement(l.compte))) continue;
    let net = 0;
    for (const l of lignesEcriture) {
      if (l.compte === "512") net += l.sens === "debit" ? l.montant : -l.montant;
    }
    if (net > 0) cumul.enc += net;
    else cumul.dec += -net;
  }
  return [...parMois.entries()].map(([mois, c]) => ({
    mois,
    encaissements: c.enc,
    decaissements: c.dec,
    chiffreAffairesHt: c.ca,
  }));
}

export type FiabiliteRythme = "aucune" | "partielle" | "bonne";

export type RythmeMensuel = {
  readonly encaissements: number;
  readonly decaissements: number;
  /** encaissements − décaissements : ce que l'activité rapporte (ou coûte) chaque mois. */
  readonly flux: number;
  readonly chiffreAffairesHt: number;
  readonly moisObserves: number;
  readonly fiabilite: FiabiliteRythme;
};

export function rythmeMensuelBesoin(historique: readonly FluxMensuelBesoin[], regles: ReglesBesoin): RythmeMensuel {
  const n = historique.length;
  if (n === 0) {
    return { encaissements: 0, decaissements: 0, flux: 0, chiffreAffairesHt: 0, moisObserves: 0, fiabilite: "aucune" };
  }
  const moyenne = (f: (x: FluxMensuelBesoin) => number) => Math.round(historique.reduce((s, x) => s + f(x), 0) / n);
  const encaissements = moyenne((x) => x.encaissements);
  const decaissements = moyenne((x) => x.decaissements);
  return {
    encaissements,
    decaissements,
    flux: encaissements - decaissements,
    chiffreAffairesHt: moyenne((x) => x.chiffreAffairesHt),
    moisObserves: n,
    fiabilite: n >= regles.moisHistorique ? "bonne" : "partielle",
  };
}

// ------------------------------------------------------------------ Échéances connues

export type EcheanceBesoin = {
  readonly mois: number;
  readonly capital: number;
  readonly interets: number;
};

/** Échéances des prêts en cours de `moisCourant` à `moisCourant + horizon − 1` (même règle que la clôture). */
export function echeancesAVenirBesoin(
  prets: readonly Pret[],
  moisCourant: number,
  horizon: number,
): readonly EcheanceBesoin[] {
  const parMois = new Map<number, { capital: number; interets: number }>();
  for (const pret of prets) {
    if (pret.capitalRestant <= 0) continue;
    const echeancier = genererEcheancier(pret.capitalInitial, pret.tauxAnnuel, pret.dureeTotaleMois);
    for (let j = 0; j < horizon; j++) {
      const m = moisCourant + j;
      const ech = echeancier[m - pret.moisDebut - 1];
      // Déjà payée si le capital restant est déjà à ce niveau.
      if (!ech || pret.capitalRestant <= ech.capitalRestantApres) continue;
      const c = parMois.get(m) ?? { capital: 0, interets: 0 };
      parMois.set(m, { capital: c.capital + ech.amortissement, interets: c.interets + ech.interets });
    }
  }
  return [...parMois.entries()].sort((a, b) => a[0] - b[0]).map(([mois, c]) => ({ mois, ...c }));
}

// ------------------------------------------------------------------ BFR

export type BfrBesoin = {
  readonly stocks: number;
  readonly creances: number;
  readonly dettesFournisseurs: number;
  /** stocks + créances − dettes fournisseurs. */
  readonly montant: number;
  /** BFR en mois de chiffre d'affaires ; null sans ventes. */
  readonly enMoisDeVentes: number | null;
  readonly niveau: "sain" | "surveiller";
};

export function bfrBesoin(
  b: { stocks: number; creances: number; dettesFournisseurs: number },
  caMensuelHt: number,
  regles: ReglesBesoin,
): BfrBesoin {
  const montant = b.stocks + b.creances - b.dettesFournisseurs;
  const enMoisDeVentes = caMensuelHt > 0 ? Math.round((montant / caMensuelHt) * 10) / 10 : null;
  const niveau = enMoisDeVentes !== null && enMoisDeVentes > regles.bfrMoisVentesSurveiller ? "surveiller" : "sain";
  return { ...b, montant, enMoisDeVentes, niveau };
}

// ------------------------------------------------------------------ Plan de financement

export type ProjetBesoin = {
  readonly id: string;
  readonly nature: NatureProjet;
  readonly libelle: string;
  readonly montant: number;
  /** 0 = ce mois-ci, 1 = le mois prochain… */
  readonly moisDecalage: number;
};

export type DonneesBesoin = {
  readonly moisCourant: number;
  readonly tresorerie: number;
  readonly stocks: number;
  readonly creances: number;
  readonly dettesFournisseurs: number;
  readonly historique: readonly FluxMensuelBesoin[];
  readonly echeances: readonly EcheanceBesoin[];
  readonly projets: readonly ProjetBesoin[];
};

export type LignePlanBesoin = {
  readonly mois: number;
  readonly tresorerieDebut: number;
  readonly encaissements: number;
  readonly decaissements: number;
  readonly remboursements: number;
  readonly investissements: number;
  readonly tresorerieFin: number;
};

export type PlanFinancementBesoin = {
  readonly lignes: readonly LignePlanBesoin[];
  /** Emplois : ce que tu dois payer sur la période. */
  readonly emplois: { readonly investissements: number; readonly remboursementsCapital: number; readonly total: number };
  /** Ressources : ce que ton activité dégage, intérêts payés (capacité d'autofinancement simplifiée). */
  readonly ressources: { readonly autofinancement: number; readonly total: number };
  readonly variationTresorerie: number;
  /** Mois où la trésorerie est la plus basse. */
  readonly pointBas: { readonly mois: number; readonly index: number; readonly tresorerie: number };
};

export function planFinancementBesoin(
  d: DonneesBesoin,
  rythme: RythmeMensuel,
  horizon: number,
  avecProjets = true,
): PlanFinancementBesoin {
  const lignes: LignePlanBesoin[] = [];
  let treso = d.tresorerie;
  let investissements = 0;
  let capital = 0;
  let interets = 0;
  let pointBas = { mois: d.moisCourant, index: 0, tresorerie: Number.POSITIVE_INFINITY };
  for (let j = 0; j < horizon; j++) {
    const mois = d.moisCourant + j;
    const ech = d.echeances.find((x) => x.mois === mois);
    const remboursements = ech ? ech.capital + ech.interets : 0;
    const inv = avecProjets
      ? d.projets.filter((p) => Math.max(0, Math.trunc(p.moisDecalage)) === j).reduce((s, p) => s + Math.max(0, p.montant), 0)
      : 0;
    const debut = treso;
    treso = debut + rythme.encaissements - rythme.decaissements - remboursements - inv;
    investissements += inv;
    capital += ech?.capital ?? 0;
    interets += ech?.interets ?? 0;
    lignes.push({
      mois,
      tresorerieDebut: debut,
      encaissements: rythme.encaissements,
      decaissements: rythme.decaissements,
      remboursements,
      investissements: inv,
      tresorerieFin: treso,
    });
    if (treso < pointBas.tresorerie) pointBas = { mois, index: j, tresorerie: treso };
  }
  if (horizon === 0) pointBas = { mois: d.moisCourant, index: 0, tresorerie: d.tresorerie };
  const autofinancement = rythme.flux * horizon - interets;
  return {
    lignes,
    emplois: { investissements, remboursementsCapital: capital, total: investissements + capital },
    ressources: { autofinancement, total: autofinancement },
    variationTresorerie: autofinancement - investissements - capital,
    pointBas,
  };
}

// ------------------------------------------------------------------ Alerte

export type NiveauAlerte = "sain" | "surveiller" | "danger";

export type AlerteTresorerie = {
  readonly niveau: NiveauAlerte;
  readonly tresorerieMin: number;
  readonly moisMin: number;
  /** Premier mois où le compte passerait à découvert ; null sinon. */
  readonly premierMoisDecouvert: number | null;
  readonly fiabilite: FiabiliteRythme;
};

/** Ce qui arrive dans les prochains mois si tu ne changes rien (sans tes projets). */
export function alerteTresorerieBesoin(
  d: DonneesBesoin,
  rythme: RythmeMensuel,
  coussin: number,
  regles: ReglesBesoin,
): AlerteTresorerie {
  const plan = planFinancementBesoin(d, rythme, regles.horizonAlerteMois, false);
  const decouvert = plan.lignes.find((l) => l.tresorerieFin < 0);
  const min = plan.pointBas.tresorerie;
  const niveau: NiveauAlerte = min < 0 ? "danger" : min < coussin ? "surveiller" : "sain";
  return {
    niveau,
    tresorerieMin: min,
    moisMin: plan.pointBas.mois,
    premierMoisDecouvert: decouvert ? decouvert.mois : null,
    fiabilite: rythme.fiabilite,
  };
}

// ------------------------------------------------------------------ Conseils

export type OutilConseil = ObjetPret | "activite" | "aucun";

export type ConseilFinancement = {
  readonly id: string;
  readonly outil: OutilConseil;
  readonly titre: string;
  readonly phrase: string;
  /** Prêt conseillé (absent pour un conseil sans prêt). */
  readonly montant?: number;
  readonly dureeMois?: number;
  /** Lien vers l'onglet « Emprunter » pré-rempli. */
  readonly lien?: string;
  /** Le besoin dépasse le plafond d'un prêt de ce type : il faudra un apport ou deux prêts. */
  readonly depassePlafond: boolean;
};

export function lienEmprunter(objet: ObjetPret, montant: number, dureeMois: number): string {
  return `/banque?onglet=emprunter&objet=${objet}&montant=${montant}&duree=${dureeMois}`;
}

const OBJET_DE_NATURE: Readonly<Record<NatureProjet, ObjetPret>> = {
  local: "immobilier",
  materiel: "equipement",
  boutique: "equipement",
  stock: "tresorerie",
};

export type DecompositionBesoin = {
  readonly tresorerieActuelle: number;
  /** Ce que l'activité rapporte (ou coûte) jusqu'au point bas. */
  readonly fluxActivite: number;
  /** Échéances de prêts payées jusqu'au point bas. */
  readonly remboursements: number;
  /** Projets payés jusqu'au point bas. */
  readonly investissements: number;
  /** = trésorerie au point bas. */
  readonly tresoreriePointBas: number;
  readonly coussin: number;
  /** = max(0, coussin − trésorerie au point bas). */
  readonly besoin: number;
};

export type AnalyseBesoin = {
  readonly rythme: RythmeMensuel;
  readonly bfr: BfrBesoin;
  readonly coussin: number;
  readonly plan: PlanFinancementBesoin;
  readonly decomposition: DecompositionBesoin;
  readonly besoin: number;
  readonly alerte: AlerteTresorerie;
  readonly conseils: readonly ConseilFinancement[];
};

/** Coussin de sécurité : N mois de décaissements courants, jamais moins que le minimum. */
export function coussinBesoin(rythme: RythmeMensuel, regles: ReglesBesoin): number {
  return Math.max(regles.coussinMinimum, Math.round(rythme.decaissements * regles.coussinMoisDecaissements));
}

export function analyserBesoin(d: DonneesBesoin, regles: ReglesBesoin, reglesPret: ReglesPret): AnalyseBesoin {
  const rythme = rythmeMensuelBesoin(d.historique, regles);
  const bfr = bfrBesoin(d, rythme.chiffreAffairesHt, regles);
  const coussin = coussinBesoin(rythme, regles);
  const plan = planFinancementBesoin(d, rythme, regles.horizonPlanMois);
  const k = plan.pointBas.index;
  const jusquAuPointBas = plan.lignes.slice(0, k + 1);
  const decompositionSansBesoin = {
    tresorerieActuelle: d.tresorerie,
    fluxActivite: jusquAuPointBas.reduce((s, l) => s + l.encaissements - l.decaissements, 0),
    remboursements: jusquAuPointBas.reduce((s, l) => s + l.remboursements, 0),
    investissements: jusquAuPointBas.reduce((s, l) => s + l.investissements, 0),
    tresoreriePointBas: plan.pointBas.tresorerie,
    coussin,
  };
  const besoin = Math.max(0, coussin - plan.pointBas.tresorerie);
  const decomposition: DecompositionBesoin = { ...decompositionSansBesoin, besoin };
  const alerte = alerteTresorerieBesoin(d, rythme, coussin, regles);
  const conseils = conseilsFinancement(d, rythme, besoin, k, regles, reglesPret);
  return { rythme, bfr, coussin, plan, decomposition, besoin, alerte, conseils };
}

function arrondirAuDessus(montant: number, pas: number): number {
  return Math.ceil(montant / pas) * pas;
}

/**
 * Découpe le besoin par outil : d'abord les projets longs payés avant le point bas (local, puis
 * matériel et boutique), le reste en crédit de stock. Règles, pas d'IA.
 */
export function conseilsFinancement(
  d: DonneesBesoin,
  rythme: RythmeMensuel,
  besoin: number,
  indexPointBas: number,
  regles: ReglesBesoin,
  reglesPret: ReglesPret,
): readonly ConseilFinancement[] {
  const conseils: ConseilFinancement[] = [];
  if (rythme.flux < 0) {
    conseils.push({
      id: "activite",
      outil: "activite",
      titre: "D'abord, arrêter l'hémorragie",
      phrase: `Ton activité dépense ${eurosTexte(-rythme.flux)} de plus qu'elle n'encaisse chaque mois. Un prêt ne fait que repousser le problème : vise ton point mort (plus de ventes, moins de charges) avant d'emprunter pour tenir.`,
      depassePlafond: false,
    });
  }
  if (besoin <= 0) {
    conseils.push({
      id: "aucun",
      outil: "aucun",
      titre: "Pas besoin d'emprunter",
      phrase:
        d.projets.length > 0
          ? "Ta trésorerie paie tes projets sans passer sous ton coussin de sécurité. Emprunter quand même pour du matériel ou un local garde ta trésorerie intacte, au prix des intérêts."
          : "Ta trésorerie couvre les douze prochains mois et ton coussin de sécurité. Garde ta capacité d'emprunt pour un projet.",
      depassePlafond: false,
    });
    return conseils;
  }

  const avant = d.projets.filter((p) => Math.max(0, Math.trunc(p.moisDecalage)) <= indexPointBas);
  const somme = (natures: readonly NatureProjet[]) =>
    avant.filter((p) => natures.includes(p.nature)).reduce((s, p) => s + Math.max(0, p.montant), 0);
  let reste = besoin;
  const parts: Array<{ objet: ObjetPret; nature: NatureProjet | "tresorerie"; montant: number }> = [];
  const prendre = (objet: ObjetPret, nature: NatureProjet | "tresorerie", plafond: number) => {
    const m = Math.min(reste, plafond);
    if (m > 0) {
      parts.push({ objet, nature, montant: m });
      reste -= m;
    }
  };
  prendre("immobilier", "local", somme(["local"]));
  const boutique = somme(["boutique"]);
  const materiel = somme(["materiel"]);
  prendre("equipement", boutique > materiel ? "boutique" : "materiel", materiel + boutique);
  prendre("tresorerie", somme(["stock"]) > 0 ? "stock" : "tresorerie", reste);

  for (const part of parts) {
    const regle = reglesPret.parObjet[part.objet];
    const arrondi = arrondirAuDessus(part.montant, regles.arrondi);
    const depassePlafond = arrondi > regle.plafondMontant;
    const montant = Math.min(arrondi, regle.plafondMontant);
    const dureeMois = Math.min(regle.dureeMaxMois, Math.max(regle.dureeMinMois, regles.dureeConseillee[part.nature]));
    const texte = TEXTES_CONSEIL[part.objet];
    conseils.push({
      id: `pret_${part.objet}`,
      outil: part.objet,
      titre: texte.titre,
      phrase:
        texte.phrase(dureeMois) +
        (depassePlafond
          ? ` Ton besoin (${eurosTexte(arrondi)}) dépasse le plafond d'un tel prêt : il faudra un apport, ou étaler ton projet.`
          : ""),
      montant,
      dureeMois,
      lien: lienEmprunter(part.objet, montant, dureeMois),
      depassePlafond,
    });
  }
  return conseils;
}

const TEXTES_CONSEIL: Readonly<Record<ObjetPret, { titre: string; phrase: (duree: number) => string }>> = {
  immobilier: {
    titre: "Un prêt immobilier pour ton local",
    phrase: (d) =>
      `Un local sert des années : finance-le sur ${Math.round(d / 12)} ans, la mensualité reste légère et ta trésorerie reste pour le quotidien.`,
  },
  equipement: {
    titre: "Un prêt d'équipement pour ton matériel",
    phrase: (d) =>
      `Ton matériel va produire pendant des années : rembourse-le sur ${d} mois, à peu près sa durée d'usage, avec ce qu'il te rapporte.`,
  },
  tresorerie: {
    titre: "Un crédit de stock pour passer le cap",
    phrase: (d) =>
      `Ton trou de trésorerie vient de ton stock et de tes clients qui paient tard : un crédit court de ${d} mois, remboursé quand tu vends, le comble sans t'endetter pour des années.`,
  },
};

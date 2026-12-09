// Chantier A (« Ma dette ») : calculs d'affichage seulement (positions, graduations, mots).
// Aucun chiffre métier ici : les ratios, seuils et montants viennent du moteur (regles/dette).

import type {
  CleRatioDette,
  MotifRatioDette,
  NiveauDette,
  SeuilsRatioDette,
  VerdictDette,
} from "@kapital/engine";

export type TonSante = "bon" | "alerte" | "critique" | "neutre";

/** Le mot et le ton de chaque niveau : la couleur n'est jamais seule. */
export const NIVEAUX: Readonly<Record<NiveauDette, { mot: string; ton: TonSante }>> = {
  sain: { mot: "sain", ton: "bon" },
  surveiller: { mot: "à surveiller", ton: "alerte" },
  dangereux: { mot: "dangereux", ton: "critique" },
  inconnu: { mot: "pas encore calculable", ton: "neutre" },
};

export const OBJETS_PRET: Readonly<Record<string, string>> = {
  tresorerie: "Prêt de trésorerie",
  equipement: "Prêt d'équipement",
  immobilier: "Prêt immobilier",
};

export function libelleObjet(objet: string | null): string {
  return (objet && OBJETS_PRET[objet]) || "Prêt";
}

/** « 12 345 € » : euros arrondis, pour les grands chiffres. */
export function eurosArrondis(centimes: number): string {
  return `${Math.round(centimes / 100).toLocaleString("fr-FR")} €`;
}

/** « 0,85 » */
export function nombre(n: number, decimales = 2): string {
  return n.toLocaleString("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

/** « 7,5 % » */
export function pourcent(ratio: number, decimales = 1): string {
  return `${(ratio * 100).toLocaleString("fr-FR", { maximumFractionDigits: decimales })} %`;
}

/** Valeur d'un ratio, dans son unité. */
export function valeurRatio(cle: CleRatioDette, v: number): string {
  if (cle === "anneesRemboursement") {
    const t = nombre(v, 1);
    return `${t} an${v >= 2 ? "s" : ""}`;
  }
  if (cle === "partCaRemboursements") return pourcent(v);
  return nombre(v, 2);
}

export const TITRES_RATIOS: Readonly<Record<CleRatioDette, string>> = {
  detteSurFondsPropres: "Dette / fonds propres",
  anneesRemboursement: "Années pour rembourser",
  partCaRemboursements: "Part des ventes pour rembourser",
};

/** Ce qui fait pencher le verdict, en quelques mots (après « parce que »). */
export const CAUSES_RATIOS: Readonly<Record<CleRatioDette, string>> = {
  detteSurFondsPropres: "tu dois beaucoup par rapport à ce que l'entreprise possède en propre",
  anneesRemboursement: "ton activité rembourse lentement ta dette",
  partCaRemboursements: "les échéances pèsent lourd sur tes ventes",
};

/** Phrase quand un ratio n'a pas de valeur. */
export const MOTIFS: Readonly<Record<Exclude<MotifRatioDette, "calcule" | "sans_dette">, string>> = {
  fonds_propres_negatifs: "Tes fonds propres sont nuls ou négatifs : l'entreprise doit plus qu'elle ne possède.",
  resultat_negatif: "Ton activité perd de l'argent : elle ne dégage rien pour rembourser.",
  chiffre_affaires_nul: "Aucune vente sur la période : rien ne finance les échéances.",
  historique_insuffisant: "Il faut au moins une semaine d'activité pour mesurer tes ventes et ton résultat.",
};

export const VERDICTS: Readonly<Record<VerdictDette, { titre: string; conseil: string }>> = {
  sans_dette: {
    titre: "Aucune dette en cours",
    conseil: "Tu ne dois rien aux prêteurs. Un emprunt bien choisi peut accélérer un projet rentable.",
  },
  sain: {
    titre: "Ta dette est saine",
    conseil: "Ton entreprise porte sa dette sans difficulté. Tu peux encore emprunter si un projet le justifie.",
  },
  surveiller: {
    titre: "Ta dette est à surveiller",
    conseil: "Évite d'emprunter davantage pour l'instant : augmente ton résultat ou rembourse plus tôt.",
  },
  dangereux: {
    titre: "Ta dette est dangereuse",
    conseil: "Les prêteurs hésiteront à te suivre. Priorité à la trésorerie et au remboursement.",
  },
  inconnu: {
    titre: "Trop tôt pour juger",
    conseil: "Reviens après quelques jours d'activité : il faut des ventes pour mesurer ta capacité à rembourser.",
  },
};

/** Phrase « parce que A et B ». */
export function phraseCauses(cles: readonly CleRatioDette[]): string | null {
  if (cles.length === 0) return null;
  const morceaux = cles.map((c) => CAUSES_RATIOS[c]);
  const fin = morceaux.pop()!;
  return `Parce que ${morceaux.length > 0 ? `${morceaux.join(", ")} et ${fin}` : fin}.`;
}

/**
 * Jauge à trois zones : l'échelle va jusqu'à 1,5 fois le seuil dangereux. Positions en %
 * (0 à 100) des deux seuils et de la valeur ; `deborde` si la valeur sort de l'échelle.
 */
export function positionsJauge(
  valeur: number,
  seuils: SeuilsRatioDette,
): { seuilSurveiller: number; seuilDanger: number; valeur: number; deborde: boolean } {
  const max = seuils.danger * 1.5;
  const pct = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));
  return {
    seuilSurveiller: pct(seuils.surveiller),
    seuilDanger: pct(seuils.danger),
    valeur: pct(valeur),
    deborde: valeur > max,
  };
}

/** Graduations rondes (1, 2 ou 5 × 10^n) pour un axe de 0 à au moins `plusHaut`. */
export function echelleRonde(plusHaut: number, nbPasCible = 4): { max: number; graduations: number[] } {
  if (!(plusHaut > 0)) return { max: 1, graduations: [0, 1] };
  const brut = plusHaut / nbPasCible;
  const puissance = Math.pow(10, Math.floor(Math.log10(brut)));
  const pas = [1, 2, 5, 10].map((k) => k * puissance).find((p) => p >= brut) ?? 10 * puissance;
  const max = Math.ceil(plusHaut / pas) * pas;
  const graduations: number[] = [];
  for (let i = 0; i * pas <= max + pas / 1000; i++) graduations.push(i * pas);
  return { max, graduations };
}

/**
 * Lignes à montrer d'abord dans l'échéancier : `nb` lignes à partir de deux échéances avant
 * la prochaine (pour voir les dernières payées), sans sortir du tableau.
 */
export function fenetreLignes(total: number, indexProchaine: number, nb: number): { debut: number; fin: number } {
  if (total <= nb) return { debut: 0, fin: total };
  const ancre = indexProchaine < 0 ? total : indexProchaine;
  const debut = Math.max(0, Math.min(ancre - 2, total - nb));
  return { debut, fin: debut + nb };
}

/** Un libellé d'axe sur `pas` barres, pour ne pas les chevaucher. */
export function pasEtiquettes(nbBarres: number, maxEtiquettes = 8): number {
  return Math.max(1, Math.ceil(nbBarres / maxEtiquettes));
}

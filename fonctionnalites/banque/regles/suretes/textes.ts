import type { TypeCovenant, TypeSurete } from "../types.js";

// Chantier D : ce que chaque sûreté veut dire pour le joueur, en une phrase, et ce qu'il
// risque. Droit français à jour de la réforme des sûretés (ordonnance n° 2021-1192 du
// 15 septembre 2021, en vigueur le 1er janvier 2022). Aucun chiffre ici : les montants
// viennent des offres.

export type DescriptionSurete = {
  /** Nom court affiché sur la pastille. */
  readonly nom: string;
  /** Ce que c'est, en une phrase, au tutoiement. */
  readonly phrase: string;
  /** Ce qui se passe concrètement si tu ne rembourses plus. */
  readonly risque: string;
  /** Réel (un bien) ou personnel (une personne qui paie à ta place). */
  readonly nature: "reelle" | "personnelle";
  /** Texte applicable, pour qui veut aller plus loin. */
  readonly droit: string;
};

export const DESCRIPTION_SURETES: Readonly<Record<TypeSurete, DescriptionSurete>> = {
  caution_dirigeant: {
    nom: "Caution du dirigeant",
    phrase: "Tu promets personnellement de payer la banque si ta société ne le fait pas, jusqu'à un montant écrit de ta main.",
    risque: "La banque te réclame la somme sur ton argent personnel ; ta société te doit ensuite ce que tu as payé pour elle.",
    nature: "personnelle",
    droit:
      "C. civ. art. 2288 et s. Mention écrite par la caution elle-même (art. 2297) ; un engagement manifestement disproportionné à tes revenus et à ton patrimoine est réduit à ce que tu pouvais payer (art. 2300) ; recours contre la société après paiement (art. 2308 et 2309). La déchéance du terme de la société n'atteint la caution que si le contrat le prévoit (art. 1305-5 et jurisprudence constante) : c'est la clause usuelle des banques, retenue dans le jeu.",
  },
  nantissement_fonds: {
    nom: "Nantissement du fonds de commerce",
    phrase: "Tu donnes en garantie ton fonds de commerce : ta clientèle, ton nom, ton droit au bail et le matériel désigné à l'acte.",
    risque: "Le prêteur peut faire vendre les éléments du fonds ; dans le jeu, le matériel est vendu avec une décote et un loueur te le reloue.",
    nature: "reelle",
    droit:
      "C. com. art. L142-1 et s. : acte écrit inscrit au greffe ; le matériel n'est compris que s'il est désigné (art. L142-2) ; vente forcée du fonds (art. L143-5).",
  },
  nantissement_materiel: {
    nom: "Gage du matériel",
    phrase: "Tu gardes et utilises tes machines, mais elles servent de garantie au prêteur qui les a financées.",
    risque: "En cas de défaut, les machines sont vendues avec une décote ; dans le jeu, un loueur les rachète et te les loue.",
    nature: "reelle",
    droit:
      "Gage sans dépossession de droit commun, C. civ. art. 2333 et s., inscrit au registre des sûretés mobilières (art. 2338). L'ancien nantissement de l'outillage et du matériel (C. com. art. L525-1 et s.) a été abrogé au 1er janvier 2022.",
  },
  gage_stocks: {
    nom: "Gage des stocks",
    phrase: "Tes tissus et tes pièces en stock servent de garantie : tu continues à les vendre, mais tu dois en garder assez.",
    risque: "En cas de défaut, le prêteur fait vendre ou se fait attribuer le stock, bien en dessous de ce qu'il t'a coûté.",
    nature: "reelle",
    droit:
      "Gage de droit commun sur des biens fongibles, C. civ. art. 2333 et 2342 ; vente (art. 2346) ou attribution (art. 2347 et 2348). Le gage des stocks du Code de commerce (art. L527-1 et s.) a été abrogé au 1er janvier 2022.",
  },
  hypotheque: {
    nom: "Hypothèque",
    phrase: "Ton local sert de garantie : il reste à toi, mais le prêteur est payé en premier sur son prix s'il doit être vendu.",
    risque: "En cas de défaut, le local est saisi et vendu aux enchères ; dans le jeu, l'acquéreur te le loue ensuite.",
    nature: "reelle",
    droit:
      "C. civ. art. 2385 et s. Pour un prêt qui finance l'achat du local : hypothèque légale spéciale du prêteur de deniers (art. 2402, 2°), qui a remplacé l'ancien privilège de prêteur de deniers depuis le 1er janvier 2022 et prend rang au jour de son inscription. Sur un local déjà possédé : hypothèque conventionnelle par acte notarié (art. 2409 et s.). Saisie : C. proc. civ. exéc. art. L311-1 et s.",
  },
  garantie_publique: {
    nom: "Garantie publique",
    phrase: "Un fonds public (fictif, inspiré de Bpifrance) promet à la banque de lui rembourser une part de sa perte si tu fais défaut.",
    risque: "Elle protège la banque, pas toi : ta dette reste due en entier, et tu paies une commission à la signature.",
    nature: "personnelle",
    droit:
      "Garantie fictive du jeu, inspirée des garanties de Bpifrance : elle ne bénéficie qu'au prêteur et n'est jamais opposable par l'emprunteur ou ses cautions pour réduire leur dette.",
  },
};

export type DescriptionCovenant = {
  readonly nom: string;
  /** Ce que tu promets, en une phrase. */
  readonly phrase: string;
  /** Unité du seuil, pour l'affichage. */
  readonly unite: "ratio" | "centimes";
  /** Sens : un maximum (la valeur doit rester en dessous) ou un minimum. */
  readonly sens: "max" | "min";
};

export const DESCRIPTION_COVENANTS: Readonly<Record<TypeCovenant, DescriptionCovenant>> = {
  dette_sur_ebe_max: {
    nom: "Dette / EBE",
    phrase: "Ta dette ne doit pas dépasser quelques années de ce que ton activité dégage (l'EBE, avant intérêts et amortissements).",
    unite: "ratio",
    sens: "max",
  },
  dette_sur_fonds_propres_max: {
    nom: "Dette / fonds propres",
    phrase: "Tu ne dois pas devoir beaucoup plus que ce que toi et tes bénéfices avez mis dans la société.",
    unite: "ratio",
    sens: "max",
  },
  tresorerie_min: {
    nom: "Trésorerie minimale",
    phrase: "Tu dois toujours garder au moins ce montant sur ton compte en fin de mois.",
    unite: "centimes",
    sens: "min",
  },
};

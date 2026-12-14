import preteursBruts from "../preteurs-v1.json" with { type: "json" };
import { ValidationError } from "./validate.js";

// Banque, chantier C : catalogue des prêteurs fictifs (fonctionnalites/banque/decisions/C-offres.md).
// Montants en centimes entiers, taux en ratio annuel (0.004 = 0,4 point).

export type ProfilPreteurCatalogue = "banque" | "fonds";
export type LettreNoteCatalogue = "A" | "B" | "C" | "D" | "E";
export type ObjetPretCatalogue = "tresorerie" | "equipement" | "immobilier";

export type TypePreteur = {
  id: string;
  nom: string;
  profil: ProfilPreteurCatalogue;
  /** Une phrase qui dit pourquoi choisir ce prêteur. */
  accroche: string;
  description: string;
  /** Moins bonne note acceptée (A meilleure, E pire). */
  note_max: LettreNoteCatalogue;
  /** Moins bonne note acceptée pour l'objet préféré (null : la même que note_max). */
  note_max_objet_prefere: LettreNoteCatalogue | null;
  objets_finances: ObjetPretCatalogue[];
  objet_prefere: ObjetPretCatalogue | null;
  /** Baisse du taux pour l'objet préféré (ratio annuel). */
  remise_objet_prefere: number;
  /** Ajouté au taux de base (ratio annuel, négatif = moins cher). */
  ajustement_taux: number;
  /** Le taux ne descend jamais sous €STR + marge_plancher (ratio annuel). */
  marge_plancher: number;
  montant_max_centimes: number;
  duree_max_mois: number;
  /** Frais de dossier : ratio du montant, avec un minimum en centimes. */
  frais_dossier_ratio: number;
  frais_dossier_min_centimes: number;
  /** Heures entre le dépôt de la demande et la signature possible (0 = immédiat). */
  delai_reponse_heures: number;
  /** Propose le remboursement in fine. */
  in_fine: boolean;
  /** Chance de base qu'une négociation réussisse (0 à 1). */
  souplesse_negociation: number;
  /** Baisse de taux obtenue quand la négociation du taux réussit (ratio annuel). */
  baisse_negociation: number;
  /**
   * Couverture des échéances exigée : CAF mensuelle ÷ (échéances en cours + nouvelle échéance).
   * 0 = le prêteur ne regarde pas les bénéfices (prêt adossé au stock).
   */
  couverture_min: number;
  /** Part d'un investissement (équipement, immobilier) que l'entreprise doit apporter elle-même. */
  apport_min: number;
  /** Apport exigé pour un local, s'il diffère (absent : apport_min). */
  apport_min_immobilier?: number;
  /** Moins bonne note acceptée si une garantie publique couvre le prêt (absent : aucune exception). */
  note_max_garantie_publique?: LettreNoteCatalogue;
  /** Ne prête que sur le stock : au plus sa valeur de vente forcée. */
  adosse_stocks?: boolean;
  /** Mot affiché à la place du profil (ex. « Plateforme »). */
  libelle_profil?: string;
  /** false : gardé au catalogue pour les prêts signés, mais ne fait plus d'offres. Absent = true. */
  actif?: boolean;
  /** Multiplie le bonus de fidélité (relation bancaire). */
  coefficient_relation: number;
  source: string;
};

const LETTRES: readonly string[] = ["A", "B", "C", "D", "E"];
const OBJETS: readonly string[] = ["tresorerie", "equipement", "immobilier"];

function estObjet(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function chaine(o: Record<string, unknown>, champ: string, ctx: string): string {
  const v = o[champ];
  if (typeof v !== "string" || v.trim() === "") throw new ValidationError(`${ctx} : champ "${champ}" manquant ou vide.`);
  return v;
}

function nombre(o: Record<string, unknown>, champ: string, ctx: string, min: number, max = Infinity): number {
  const v = o[champ];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new ValidationError(`${ctx} : "${champ}" doit être un nombre fini.`);
  if (v < min || v > max) throw new ValidationError(`${ctx} : "${champ}" doit être entre ${min} et ${max} (reçu ${v}).`);
  return v;
}

function entier(o: Record<string, unknown>, champ: string, ctx: string, min: number): number {
  const v = nombre(o, champ, ctx, min);
  if (!Number.isInteger(v)) throw new ValidationError(`${ctx} : "${champ}" doit être un entier (reçu ${v}).`);
  return v;
}

function booleen(o: Record<string, unknown>, champ: string, ctx: string): boolean | undefined {
  const v = o[champ];
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw new ValidationError(`${ctx} : "${champ}" doit être vrai ou faux.`);
  return v;
}

function lettre(v: unknown, champ: string, ctx: string): LettreNoteCatalogue {
  if (typeof v !== "string" || !LETTRES.includes(v)) {
    throw new ValidationError(`${ctx} : "${champ}" doit être une note de A à E (reçu ${String(v)}).`);
  }
  return v as LettreNoteCatalogue;
}

function objetPret(v: unknown, champ: string, ctx: string): ObjetPretCatalogue {
  if (typeof v !== "string" || !OBJETS.includes(v)) {
    throw new ValidationError(`${ctx} : "${champ}" doit être tresorerie, equipement ou immobilier (reçu ${String(v)}).`);
  }
  return v as ObjetPretCatalogue;
}

function validerPreteur(brut: unknown, i: number): TypePreteur {
  if (!estObjet(brut)) throw new ValidationError(`Prêteur n°${i + 1} : doit être un objet.`);
  const id = chaine(brut, "id", `Prêteur n°${i + 1}`);
  const ctx = `Prêteur ${id}`;
  const profil = brut["profil"];
  if (profil !== "banque" && profil !== "fonds") throw new ValidationError(`${ctx} : "profil" doit être banque ou fonds.`);
  const objetsBruts = brut["objets_finances"];
  if (!Array.isArray(objetsBruts) || objetsBruts.length === 0) {
    throw new ValidationError(`${ctx} : "objets_finances" doit être une liste non vide.`);
  }
  const objets_finances = objetsBruts.map((o) => objetPret(o, "objets_finances", ctx));
  const objet_prefere = brut["objet_prefere"] === null ? null : objetPret(brut["objet_prefere"], "objet_prefere", ctx);
  if (objet_prefere && !objets_finances.includes(objet_prefere)) {
    throw new ValidationError(`${ctx} : l'objet préféré doit faire partie des objets financés.`);
  }
  const note_max_objet_prefere =
    brut["note_max_objet_prefere"] === null ? null : lettre(brut["note_max_objet_prefere"], "note_max_objet_prefere", ctx);
  if (note_max_objet_prefere && !objet_prefere) {
    throw new ValidationError(`${ctx} : une note pour l'objet préféré demande un objet préféré.`);
  }
  const in_fine = brut["in_fine"];
  if (typeof in_fine !== "boolean") throw new ValidationError(`${ctx} : "in_fine" doit être vrai ou faux.`);
  return {
    id,
    nom: chaine(brut, "nom", ctx),
    profil,
    accroche: chaine(brut, "accroche", ctx),
    description: chaine(brut, "description", ctx),
    note_max: lettre(brut["note_max"], "note_max", ctx),
    note_max_objet_prefere,
    objets_finances,
    objet_prefere,
    remise_objet_prefere: nombre(brut, "remise_objet_prefere", ctx, 0, 0.05),
    ajustement_taux: nombre(brut, "ajustement_taux", ctx, -0.05, 0.2),
    marge_plancher: nombre(brut, "marge_plancher", ctx, 0, 0.2),
    montant_max_centimes: entier(brut, "montant_max_centimes", ctx, 1),
    duree_max_mois: entier(brut, "duree_max_mois", ctx, 1),
    frais_dossier_ratio: nombre(brut, "frais_dossier_ratio", ctx, 0, 0.1),
    frais_dossier_min_centimes: entier(brut, "frais_dossier_min_centimes", ctx, 0),
    delai_reponse_heures: nombre(brut, "delai_reponse_heures", ctx, 0, 24 * 30),
    in_fine,
    souplesse_negociation: nombre(brut, "souplesse_negociation", ctx, 0, 1),
    baisse_negociation: nombre(brut, "baisse_negociation", ctx, 0, 0.05),
    couverture_min: nombre(brut, "couverture_min", ctx, 0, 5),
    apport_min: nombre(brut, "apport_min", ctx, 0, 0.9),
    ...(brut["apport_min_immobilier"] === undefined
      ? {}
      : { apport_min_immobilier: nombre(brut, "apport_min_immobilier", ctx, 0, 0.9) }),
    ...(brut["note_max_garantie_publique"] === undefined
      ? {}
      : { note_max_garantie_publique: lettre(brut["note_max_garantie_publique"], "note_max_garantie_publique", ctx) }),
    ...(booleen(brut, "adosse_stocks", ctx) === undefined ? {} : { adosse_stocks: booleen(brut, "adosse_stocks", ctx)! }),
    ...(brut["libelle_profil"] === undefined ? {} : { libelle_profil: chaine(brut, "libelle_profil", ctx) }),
    ...(booleen(brut, "actif", ctx) === undefined ? {} : { actif: booleen(brut, "actif", ctx)! }),
    coefficient_relation: nombre(brut, "coefficient_relation", ctx, 0, 10),
    source: chaine(brut, "source", ctx),
  };
}

/** Vérifie le catalogue des prêteurs : champs, bornes, identifiants uniques. */
export function validerPreteurs(brut: unknown): TypePreteur[] {
  if (!Array.isArray(brut) || brut.length === 0) {
    throw new ValidationError("Le catalogue des prêteurs doit être une liste non vide.");
  }
  const preteurs = brut.map(validerPreteur);
  const vus = new Set<string>();
  for (const p of preteurs) {
    if (vus.has(p.id)) throw new ValidationError(`Prêteur ${p.id} : identifiant en double.`);
    vus.add(p.id);
  }
  return preteurs;
}

export function chargerPreteursV1(): TypePreteur[] {
  return validerPreteurs(preteursBruts);
}

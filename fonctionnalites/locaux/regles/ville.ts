import type { Parametres, TypeBatiment } from "@kapital/content";
import { centimes, type Centimes } from "../../../noyau/regles/types/primitifs.js";

// Deux villes fictives : la petite (prix du catalogue) et la grande (loyer, charges et prix plus
// élevés, mais plus de passage pour un magasin). Les coefficients viennent des paramètres sourcés
// ville_grande_*. Fonctions pures.

export class ErreurVille extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurVille";
  }
}

export type Ville = "petite" | "grande";
export const VILLES: readonly Ville[] = ["petite", "grande"];

export type ParametresVille = {
  readonly coefLoyer: number;
  readonly coefPrix: number;
  readonly coefPassants: number;
};

function lireCoefficient(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new ErreurVille(`Paramètre manquant : ${cle}`);
  if (!(p.valeur > 0)) throw new ErreurVille(`${cle} doit être > 0, reçu ${p.valeur}.`);
  return p.valeur;
}

export function parametresVilleDepuis(params: Parametres): ParametresVille {
  return {
    coefLoyer: lireCoefficient(params, "ville_grande_coef_loyer"),
    coefPrix: lireCoefficient(params, "ville_grande_coef_prix"),
    coefPassants: lireCoefficient(params, "ville_grande_coef_passants"),
  };
}

export type PrixLocal = {
  readonly loyerMensuel: Centimes;
  readonly chargesMensuelles: Centimes;
  readonly prixAchat: Centimes;
  readonly amenagement: Centimes;
};

/** Prix d'un local du catalogue dans une ville. L'aménagement (travaux) ne dépend pas de la ville. */
export function prixSelonVille(
  batiment: Pick<
    TypeBatiment,
    "loyer_mensuel_centimes" | "charges_mensuelles_centimes" | "prix_achat_centimes" | "amenagement_centimes"
  >,
  ville: Ville,
  params: Parametres,
): PrixLocal {
  const c = ville === "grande" ? parametresVilleDepuis(params) : { coefLoyer: 1, coefPrix: 1, coefPassants: 1 };
  return {
    loyerMensuel: centimes(Math.round(batiment.loyer_mensuel_centimes * c.coefLoyer)),
    chargesMensuelles: centimes(Math.round(batiment.charges_mensuelles_centimes * c.coefLoyer)),
    prixAchat: centimes(Math.round(batiment.prix_achat_centimes * c.coefPrix)),
    amenagement: centimes(batiment.amenagement_centimes),
  };
}

/** Passants par jour d'une boutique selon la ville. */
export function passantsSelonVille(passantsParJour: number, ville: Ville, params: Parametres): number {
  if (ville === "petite") return passantsParJour;
  return Math.round(passantsParJour * parametresVilleDepuis(params).coefPassants);
}

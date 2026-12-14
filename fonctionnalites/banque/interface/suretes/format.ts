import type { Covenant, StatutCovenant } from "@kapital/engine";
import { DESCRIPTION_COVENANTS } from "@kapital/engine";
import { formaterEuros } from "../../../../apps/web/lib/formatage";

// Chantier D : mise en forme commune aux sûretés et aux covenants (affichage seulement).

export const euros = (c: number) => `${formaterEuros(c)} €`;

/** Euros sans centimes, pour les grands chiffres : « 12 000 € ». */
export const eurosRonds = (c: number) =>
  `${(Math.round(c / 100)).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €`;

/** Baisse de taux annuelle en points : 0,003 → « 0,30 point ». */
export function points(baisse: number): string {
  const p = (baisse * 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${p} point${baisse * 100 >= 2 ? "s" : ""}`;
}

export function seuilCovenant(c: Covenant): string {
  const d = DESCRIPTION_COVENANTS[c.type];
  if (d.unite === "centimes") return `au moins ${eurosRonds(c.seuil)}`;
  return `au plus ${c.seuil.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} fois`;
}

export function valeurCovenant(type: Covenant["type"], valeur: number | null): string {
  if (valeur === null) return "infini";
  if (DESCRIPTION_COVENANTS[type].unite === "centimes") return eurosRonds(valeur);
  return `${valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} fois`;
}

export const SANTE_COVENANT: Readonly<Record<StatutCovenant, { mot: string; ton: "bon" | "alerte" | "critique"; jauge: "bon" | "or" | "critique" }>> = {
  respecte: { mot: "sain", ton: "bon", jauge: "bon" },
  proche: { mot: "à surveiller", ton: "alerte", jauge: "or" },
  manque: { mot: "dangereux", ton: "critique", jauge: "critique" },
};

export const LIBELLE_OBJET: Readonly<Record<string, string>> = {
  tresorerie: "Crédit de stock",
  equipement: "Équipement",
  immobilier: "Immobilier",
};

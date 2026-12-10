// Banque, chantier C : petites mises en forme de l'onglet « Emprunter » (aucun chiffre métier).
import type { ModeRemboursement, ObjetPret } from "@kapital/engine";

/** Ratio → « 4,62 % ». */
export const pourcent = (x: number, decimales = 2) =>
  `${(x * 100).toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: decimales })} %`;

/** Écart de taux → « 0,4 point » / « 1,2 points ». */
export const points = (x: number) => {
  const v = Math.abs(x) * 100;
  return `${v.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} point${v >= 2 ? "s" : ""}`;
};

/** Effet en points de note → « +20 » / « −15 » / « 0 ». */
export const effetNote = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${Math.abs(x)}` : "0");

export const dureeTexte = (mois: number) =>
  mois % 12 === 0 ? `${mois} mois (${mois / 12} an${mois > 12 ? "s" : ""})` : `${mois} mois`;

export const delaiTexte = (heures: number) =>
  heures <= 0 ? "Immédiat" : heures < 1 ? `${Math.round(heures * 60)} min` : `${heures.toLocaleString("fr-FR")} h`;

/** « dans 2 h 05 » / « dans 12 min ». */
export function resteTexte(ms: number): string {
  const min = Math.max(Math.ceil(ms / 60_000), 0);
  if (min < 60) return `dans ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `dans ${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}`;
}

export const heureTexte = (ms: number) =>
  new Date(ms).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

export const OBJETS_LIBELLES: ReadonlyArray<{ id: ObjetPret; titre: string; aide: string }> = [
  { id: "tresorerie", titre: "Crédit de stock", aide: "Financer une collection : 3 à 12 mois, remboursé quand le stock est vendu." },
  { id: "equipement", titre: "Équipement", aide: "Acheter des machines : sur la durée de vie du matériel, toujours amortissable." },
  { id: "immobilier", titre: "Immobilier", aide: "Acheter ou aménager un local : sur 5 à 20 ans." },
];

export const MODES_LIBELLES: ReadonlyArray<{ id: ModeRemboursement; titre: string; aide: string }> = [
  { id: "amortissable", titre: "Amortissable", aide: "Chaque mois, un peu de capital et des intérêts. Le coût total le plus bas." },
  { id: "in_fine", titre: "In fine", aide: "Chaque mois, seulement les intérêts ; tout le capital à la fin. Mensualités légères, coût plus élevé." },
];

export const LIBELLE_OBJET_COURT: Readonly<Record<ObjetPret, string>> = {
  tresorerie: "stock",
  equipement: "équipement",
  immobilier: "immobilier",
};

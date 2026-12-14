import type { Preteur, ReglesRelation } from "./regles.js";

// Chantier C : relation bancaire. Ce qu'un prêteur retient de l'entreprise : les échéances
// payées à l'heure chez lui (bonus de taux, chances de négociation) et les incidents (malus).

export type HistoriquePreteur = {
  readonly preteurId: string;
  /** Prêts signés chez ce prêteur (en cours ou remboursés). */
  readonly prets: number;
  readonly echeancesPayees: number;
  /** Incidents de paiement chez ce prêteur (chantier B). Absent = 0. */
  readonly incidents?: number;
};

export type NiveauRelation = "nouveau" | "client" | "fidele" | "degradee";

export type RelationBancaire = {
  readonly preteurId: string;
  readonly niveau: NiveauRelation;
  readonly libelle: string;
  readonly prets: number;
  readonly echeancesPayees: number;
  readonly incidents: number;
  /** Effet sur le taux (ratio annuel) : négatif = moins cher, positif = plus cher. */
  readonly effetTaux: number;
  /** Chances de négociation en plus (0 à 1). */
  readonly bonusNegociation: number;
};

const LIBELLES: Readonly<Record<NiveauRelation, string>> = {
  nouveau: "Nouveau client",
  client: "Client",
  fidele: "Client fidèle",
  degradee: "Relation dégradée",
};

export function relationBancaire(
  historique: HistoriquePreteur | undefined,
  preteur: Preteur,
  r: ReglesRelation,
): RelationBancaire {
  const prets = Math.max(Math.trunc(historique?.prets ?? 0), 0);
  const payees = Math.max(Math.trunc(historique?.echeancesPayees ?? 0), 0);
  const incidents = Math.max(Math.trunc(historique?.incidents ?? 0), 0);
  const bonus = Math.min(payees * r.bonusParEcheance * preteur.coefficient_relation, r.bonusMax);
  const malus = Math.min(incidents * r.malusParIncident, r.malusMax);
  const niveau: NiveauRelation =
    incidents > 0 ? "degradee" : payees >= r.echeancesFidele ? "fidele" : prets > 0 ? "client" : "nouveau";
  return {
    preteurId: preteur.id,
    niveau,
    libelle: LIBELLES[niveau],
    prets,
    echeancesPayees: payees,
    incidents,
    effetTaux: Math.round((malus - bonus) * 1e6) / 1e6 + 0,
    bonusNegociation: niveau === "fidele" ? r.bonusNegociationFidele : 0,
  };
}

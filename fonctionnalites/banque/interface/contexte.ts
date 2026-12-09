// Ce que la page Banque charge une fois et passe à chaque onglet. Partagé : on peut ajouter
// un champ, jamais en retirer (fonctionnalites/banque/CONCEPTION.md).
export type ContexteBanque = {
  readonly entrepriseId: string;
  /** Trésorerie (compte 512), en centimes. */
  readonly tresorerie: number;
  readonly moisDecouvertConsecutifs: number;
  /** Mois de jeu courant (index calendaire). */
  readonly moisCourant: number;
  /** Instant de rendu de la page (ms), pour les dates affichées. */
  readonly maintenant: number;
};

export const ONGLETS_BANQUE = [
  { id: "dette", libelle: "Ma dette", aide: "Mes prêts, mes échéances, mon endettement" },
  { id: "besoin", libelle: "Mon besoin", aide: "Ce que je dois financer et comment" },
  { id: "emprunter", libelle: "Emprunter", aide: "Comparer les prêteurs et signer" },
  { id: "garanties", libelle: "Garanties", aide: "Mes sûretés et mes engagements" },
] as const;

export type IdOngletBanque = (typeof ONGLETS_BANQUE)[number]["id"];

export function estOngletBanque(x: unknown): x is IdOngletBanque {
  return typeof x === "string" && ONGLETS_BANQUE.some((o) => o.id === x);
}

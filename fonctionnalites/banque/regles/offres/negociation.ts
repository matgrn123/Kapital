import { creerRng, graineDepuis } from "../../../../noyau/regles/moteur/rng.js";
import type { LettreNote } from "../types.js";
import { ecartTauxTexte, sureteNegociable, type LevierNegociation, type OffreDetaillee } from "./offres.js";
import { RANG_LETTRE, type Preteur, type ReglesNegociation } from "./regles.js";
import type { RelationBancaire } from "./relation.js";

// Chantier C : négociation. Une tentative par prêteur et par demande, sur le taux ou sur les
// garanties. Chances affichées avant d'essayer ; tirage déterministe : la graine est faite de la
// société, du prêteur, du levier et du mois de jeu, donc redemander le même mois ne relance pas les dés.

export const LEVIERS_NEGOCIATION: readonly LevierNegociation[] = ["taux", "suretes"];

export function estLevierNegociation(x: unknown): x is LevierNegociation {
  return typeof x === "string" && (LEVIERS_NEGOCIATION as readonly string[]).includes(x);
}

/** Chances de réussite (0 à 1) : souplesse du prêteur + effet de la note + fidélité, bornées. */
export function chancesNegociation(
  preteur: Preteur,
  lettre: LettreNote,
  relation: Pick<RelationBancaire, "bonusNegociation">,
  levier: LevierNegociation,
  r: ReglesNegociation,
): number {
  const effetNote = (RANG_LETTRE.C - RANG_LETTRE[lettre]) * r.effetParLettre;
  const brut = (preteur.souplesse_negociation + effetNote + relation.bonusNegociation) * (levier === "suretes" ? r.facteurSuretes : 1);
  return Math.round(Math.min(Math.max(brut, r.probaMin), r.probaMax) * 1000) / 1000;
}

export type LevierPossible = {
  readonly levier: LevierNegociation;
  readonly possible: boolean;
  /** Ce que le joueur obtient si ça marche, ou pourquoi ce levier n'est pas possible. */
  readonly effet: string;
};

/** Les deux leviers d'une offre : le taux (sauf au plancher) et les garanties (s'il y a une sûreté obligatoire). */
export function leviersPossibles(offre: OffreDetaillee, preteur: Preteur): readonly LevierPossible[] {
  const surete = sureteNegociable(offre.suretes);
  const margeTaux = offre.tauxAnnuel - offre.detailTaux.plancher;
  return [
    margeTaux > 0
      ? {
          levier: "taux",
          possible: true,
          effet: `Taux baissé de ${ecartTauxTexte(Math.min(preteur.baisse_negociation, margeTaux))}.`,
        }
      : { levier: "taux", possible: false, effet: "Le taux est déjà au plancher de ce prêteur." },
    surete
      ? { levier: "suretes", possible: true, effet: "Sa garantie obligatoire la plus lourde devient facultative." }
      : { levier: "suretes", possible: false, effet: "Ce prêteur n'exige aucune garantie obligatoire." },
  ];
}

export type ResultatNegociation = {
  readonly levier: LevierNegociation;
  readonly reussi: boolean;
  readonly chances: number;
  readonly message: string;
};

export function negocier(a: {
  readonly entrepriseId: string;
  readonly moisCourant: number;
  readonly preteur: Preteur;
  readonly lettre: LettreNote;
  readonly relation: Pick<RelationBancaire, "bonusNegociation">;
  readonly levier: LevierNegociation;
  readonly regles: ReglesNegociation;
}): ResultatNegociation {
  const chances = chancesNegociation(a.preteur, a.lettre, a.relation, a.levier, a.regles);
  const tirage = creerRng(graineDepuis("negociation", a.entrepriseId, a.preteur.id, a.levier, a.moisCourant))();
  const reussi = tirage < chances;
  const nom = a.preteur.nom;
  const message = reussi
    ? a.levier === "taux"
      ? `${nom} accepte de baisser son taux de ${ecartTauxTexte(a.preteur.baisse_negociation)}.`
      : `${nom} accepte de rendre facultative sa garantie la plus lourde.`
    : `${nom} ne bouge pas${a.levier === "taux" ? " sur le taux" : " sur les garanties"}. Son offre reste valable telle quelle.`;
  return { levier: a.levier, reussi, chances, message };
}

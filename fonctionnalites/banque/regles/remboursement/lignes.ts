import type { ObjetPret, Pret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, idPret, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import type { ModificationEcheancier } from "./echeancier.js";
import { lireCovenantsStockes, lireSuretesStockees } from "../suretes/garanties.js";

// Chantier B : passage entre une ligne de la table loans (Supabase) et le type Pret du moteur,
// et forme JSON des données de prêt enregistrées par les fonctions SQL de la migration 0047.
// Toutes les colonnes de 0047 sont facultatives : avant la migration, le prêt garde son
// échéancier d'origine.

export type LignePret = {
  readonly id: string;
  readonly capital_initial_centimes: number | string;
  readonly capital_restant_centimes: number | string;
  readonly taux_annuel: number | string;
  readonly duree_mois: number;
  readonly mois_jeu_debut: number | null;
  readonly objet?: string | null;
  readonly version?: number | null;
  readonly capital_base_centimes?: number | string | null;
  readonly mois_jeu_base?: number | null;
  readonly duree_base_mois?: number | null;
  readonly premier_numero_base?: number | null;
  readonly incidents?: number | null;
  readonly echeances_a_l_heure?: number | null;
  readonly reports_accordes?: number | null;
  readonly mois_jeu_decheance?: number | null;
  readonly montant_exige_centimes?: number | string | null;
  // Migration 0048 (chantier C) et garanties (chantier D).
  readonly preteur_id?: string | null;
  readonly mode?: string | null;
  readonly suretes?: unknown;
  readonly covenants?: unknown;
  // Fusion B + D (migration 0050) : mois de manquement consécutifs à un covenant.
  readonly manquements_covenants?: number | null;
};

const OBJETS: readonly ObjetPret[] = ["tresorerie", "equipement", "immobilier"];

export function pretDepuisLigne(l: LignePret): Pret {
  const objet = OBJETS.includes(l.objet as ObjetPret) ? (l.objet as ObjetPret) : "tresorerie";
  const base =
    l.capital_base_centimes != null && l.mois_jeu_base != null && l.duree_base_mois != null
      ? {
          echeancierEnCours: {
            capital: centimes(Number(l.capital_base_centimes)),
            moisDebut: moisJeu(Number(l.mois_jeu_base)),
            dureeMois: Number(l.duree_base_mois),
            premierNumero: Number(l.premier_numero_base ?? 1),
          },
        }
      : {};
  const nombre = (cle: "incidents" | "echeances_a_l_heure" | "reports_accordes" | "version") =>
    l[cle] != null && Number(l[cle]) !== 0 ? Number(l[cle]) : undefined;
  const incidents = nombre("incidents");
  const aLHeure = nombre("echeances_a_l_heure");
  const reports = nombre("reports_accordes");
  const suretes = lireSuretesStockees(l.suretes);
  const covenants = lireCovenantsStockes(l.covenants);
  return {
    id: idPret(l.id),
    objet,
    capitalInitial: centimes(Number(l.capital_initial_centimes)),
    capitalRestant: centimes(Number(l.capital_restant_centimes)),
    tauxAnnuel: Number(l.taux_annuel),
    dureeTotaleMois: l.duree_mois,
    moisDebut: moisJeu(l.mois_jeu_debut ?? 1),
    ...base,
    ...(incidents !== undefined ? { incidents } : {}),
    ...(aLHeure !== undefined ? { echeancesALHeure: aLHeure } : {}),
    ...(reports !== undefined ? { reportsAccordes: reports } : {}),
    ...(l.version != null ? { version: Number(l.version) } : {}),
    ...(l.mois_jeu_decheance != null ? { dechuAuMois: moisJeu(l.mois_jeu_decheance) } : {}),
    ...(l.montant_exige_centimes != null ? { montantExige: centimes(Number(l.montant_exige_centimes)) } : {}),
    ...(l.preteur_id ? { preteurId: l.preteur_id } : {}),
    ...(l.mode === "in_fine" ? { mode: "in_fine" as const } : {}),
    ...(suretes.length > 0 ? { suretes } : {}),
    ...(covenants.length > 0 ? { covenants } : {}),
    ...(l.manquements_covenants != null && Number(l.manquements_covenants) > 0
      ? { manquementsCovenants: Number(l.manquements_covenants) }
      : {}),
  };
}

/** État d'un prêt tel que les fonctions SQL de 0047 l'enregistrent (clés = colonnes de loans). */
export type EtatPretJson = {
  readonly id: string;
  readonly capital_restant_centimes: number;
  /** Version lue avant le calcul : la base refuse si une action l'a changée entre-temps. */
  readonly version?: number;
  readonly capital_base_centimes?: number;
  readonly mois_jeu_base?: number;
  readonly duree_base_mois?: number;
  readonly premier_numero_base?: number;
  readonly incidents?: number;
  readonly echeances_a_l_heure?: number;
  readonly reports_accordes?: number;
  readonly mois_jeu_decheance?: number;
  readonly montant_exige_centimes?: number;
  readonly manquements_covenants?: number;
};

export function etatPretJson(p: Pret): EtatPretJson {
  const b = p.echeancierEnCours;
  return {
    id: p.id as string,
    capital_restant_centimes: p.capitalRestant,
    ...(p.version !== undefined ? { version: p.version } : {}),
    ...(b
      ? {
          capital_base_centimes: b.capital,
          mois_jeu_base: b.moisDebut,
          duree_base_mois: b.dureeMois,
          premier_numero_base: b.premierNumero,
        }
      : {}),
    ...(p.incidents !== undefined ? { incidents: p.incidents } : {}),
    ...(p.echeancesALHeure !== undefined ? { echeances_a_l_heure: p.echeancesALHeure } : {}),
    ...(p.reportsAccordes !== undefined ? { reports_accordes: p.reportsAccordes } : {}),
    ...(p.dechuAuMois !== undefined ? { mois_jeu_decheance: p.dechuAuMois } : {}),
    ...(p.montantExige !== undefined ? { montant_exige_centimes: p.montantExige } : {}),
    ...(p.manquementsCovenants !== undefined ? { manquements_covenants: p.manquementsCovenants } : {}),
  };
}

export type EcheancierJson = {
  readonly loan_id: string;
  readonly depuis_numero: number;
  readonly numero_marque: number | null;
  readonly statut_marque: "reportee" | "impayee" | null;
  readonly lignes: readonly {
    readonly numero: number;
    readonly mois_jeu: number;
    readonly mensualite_centimes: number;
    readonly interets_centimes: number;
    readonly amortissement_centimes: number;
    readonly capital_restant_apres_centimes: number;
  }[];
};

export function echeancierJson(m: ModificationEcheancier): EcheancierJson {
  return {
    loan_id: m.pretId,
    depuis_numero: m.depuisNumero,
    numero_marque: m.numeroMarque,
    statut_marque: m.statutMarque,
    lignes: m.lignes.map((l) => ({
      numero: l.numero,
      mois_jeu: l.mois,
      mensualite_centimes: l.montant,
      interets_centimes: l.interets,
      amortissement_centimes: l.amortissement,
      capital_restant_apres_centimes: l.capitalRestantApres,
    })),
  };
}

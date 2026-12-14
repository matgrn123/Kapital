import type { SupabaseClient } from "@supabase/supabase-js";
import { chargerParametresV1 } from "@kapital/content";
import {
  echeancesAVenirBesoin,
  fluxMensuelsBesoin,
  reglesBesoinDepuis,
  reglesPretDepuis,
  type DonneesBesoin,
  type LigneFluxBesoin,
  type Pret,
  type ReglesBesoin,
  type ReglesPret,
} from "@kapital/engine";
import {
  chargerLignesGrandLivreSupabase,
  type LigneLedger,
} from "../../../autres/tableau-de-bord/serveur/indicateurs.js";
import { StockageSupabase } from "../../../../noyau/serveur/avance/stockageSupabase.js";

// Chantier D : lecture seule des données de « Mon besoin ». Rien n'est écrit en base ;
// les calculs sont faits par le moteur (regles/besoin), ici comme dans le navigateur.

export type LectureBesoin = {
  /** Données sans projet : le navigateur ajoute les projets du joueur et relance le moteur. */
  readonly donnees: DonneesBesoin;
  readonly regles: ReglesBesoin;
  readonly reglesPret: ReglesPret;
};

/** Soldes utiles du grand livre : stocks (31 + 35), créances clients (411), fournisseurs (401). */
export function soldesBesoin(lignes: readonly Pick<LigneLedger, "compte" | "sens" | "montant_centimes">[]): {
  stocks: number;
  creances: number;
  dettesFournisseurs: number;
} {
  let stocks = 0;
  let creances = 0;
  let dettes = 0;
  for (const l of lignes) {
    const m = Number(l.montant_centimes);
    const signeActif = l.sens === "debit" ? m : -m;
    if (l.compte === "31" || l.compte === "35") stocks += signeActif;
    else if (l.compte === "411") creances += signeActif;
    else if (l.compte === "401") dettes -= signeActif;
  }
  return { stocks, creances, dettesFournisseurs: dettes };
}

/** Assemble les données du moteur (fonction pure, testée). */
export function donneesBesoinDepuis(
  e: {
    readonly lignes: readonly LigneLedger[];
    readonly prets: readonly Pret[];
    readonly tresorerie: number;
    readonly moisCourant: number;
  },
  regles: ReglesBesoin,
): DonneesBesoin {
  const lignesFlux: LigneFluxBesoin[] = e.lignes.map((l) => ({
    ecritureId: l.ecriture_id,
    mois: Number(l.mois_jeu),
    compte: l.compte,
    sens: l.sens,
    montant: Number(l.montant_centimes),
  }));
  return {
    moisCourant: e.moisCourant,
    tresorerie: e.tresorerie,
    ...soldesBesoin(e.lignes),
    historique: fluxMensuelsBesoin(lignesFlux, e.moisCourant, regles.moisHistorique),
    echeances: echeancesAVenirBesoin(e.prets, e.moisCourant, regles.horizonPlanMois),
    projets: [],
  };
}

export async function lireBesoin(
  supabaseAdmin: SupabaseClient,
  p: { readonly companyId: string; readonly moisCourant: number; readonly tresorerie: number },
): Promise<LectureBesoin> {
  const params = chargerParametresV1();
  const regles = reglesBesoinDepuis(params);
  const [etat, lignes] = await Promise.all([
    new StockageSupabase(supabaseAdmin).chargerEtat(p.companyId, p.moisCourant),
    chargerLignesGrandLivreSupabase(supabaseAdmin, p.companyId),
  ]);
  return {
    donnees: donneesBesoinDepuis(
      { lignes, prets: etat.entreprise.prets, tresorerie: p.tresorerie, moisCourant: p.moisCourant },
      regles,
    ),
    regles,
    reglesPret: reglesPretDepuis(params),
  };
}

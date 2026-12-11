import type { SupabaseClient } from "@supabase/supabase-js";
import type { Parametres } from "@kapital/content";
import {
  achatsEsgDepuisLignes,
  reglesEsgDepuisParametres,
  scoreEsg,
  type LigneAchatMatiere,
  type LigneFabrication,
  type ScoreEsg,
} from "@kapital/engine";

// Ticket « Score ESG » : lit les commandes de matière et de fabrication des derniers mois de jeu
// (pays du fournisseur ou du façonnier), puis calcule le score avec la règle pure.
// Gouvernance : scandales des derniers mois (ticket « Cohérence », migration 0049 ; avant la
// migration, aucun).

type Embarque = { pays: string } | { pays: string }[] | null;
const paysDe = (x: Embarque): string | null => (Array.isArray(x) ? (x[0]?.pays ?? null) : (x?.pays ?? null));

/** Score ESG d'une entreprise, ou null (rien acheté, ou lecture impossible : on ne bloque rien). */
export async function chargerScoreEsg(
  supabase: SupabaseClient,
  companyId: string,
  moisEnCours: number,
  params: Parametres,
): Promise<ScoreEsg | null> {
  try {
    return await calculer(supabase, companyId, moisEnCours, params);
  } catch {
    return null;
  }
}

async function calculer(
  supabase: SupabaseClient,
  companyId: string,
  moisEnCours: number,
  params: Parametres,
): Promise<ScoreEsg | null> {
  const r = reglesEsgDepuisParametres(params);
  const depuis = moisEnCours - r.fenetreMois + 1;
  const [achatsR, fabR, scandalesR] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("quantite, prix_unitaire_centimes, suppliers(pays)")
      .eq("company_id", companyId)
      .neq("statut", "annulee")
      .gte("mois_jeu_commande", depuis),
    supabase
      .from("production_orders")
      .select("quantite, lieu_type, prix_facon_par_piece_centimes, faconniers(pays)")
      .eq("company_id", companyId)
      .neq("statut", "annulee")
      .gte("mois_jeu_commande", depuis),
    supabase
      .from("marketing_actions")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .gte("mois_scandale", depuis)
      .lte("mois_scandale", moisEnCours),
  ]);
  const scandales = scandalesR.error ? 0 : (scandalesR.count ?? 0);
  if (achatsR.error || fabR.error) return null;
  const matieres: LigneAchatMatiere[] = (
    (achatsR.data ?? []) as unknown as Array<{ quantite: number; prix_unitaire_centimes: number; suppliers: Embarque }>
  ).map((l) => ({ quantite: l.quantite, prix_unitaire_centimes: l.prix_unitaire_centimes, pays: paysDe(l.suppliers) }));
  const fabrications: LigneFabrication[] = (
    (fabR.data ?? []) as unknown as Array<{
      quantite: number;
      lieu_type: string;
      prix_facon_par_piece_centimes: number | null;
      faconniers: Embarque;
    }>
  ).map((l) => ({
    quantite: l.quantite,
    lieu_type: l.lieu_type,
    prix_facon_par_piece_centimes: l.prix_facon_par_piece_centimes,
    pays: paysDe(l.faconniers),
  }));
  return scoreEsg(achatsEsgDepuisLignes(matieres, fabrications), scandales, r);
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { chargerParametresV1 } from "@kapital/content";
import { achatsReseauxParProduit, reglesReseauxDepuisParametres } from "@kapital/engine";

// Ticket « Réseaux sociaux », amélioration 2 : une partie des personnes touchées clique et achète
// en ligne pendant le mois de la campagne. On lit les campagnes du mois (marketing_actions,
// mois_jeu de la migration 0049) et les produits vendus en ligne ; la règle pure fait le calcul.
// En cas d'erreur (migration pas encore passée…), aucun achat : on ne bloque jamais le temps.

export async function chargerAchatsReseaux(
  supabase: SupabaseClient,
  companyId: string,
  moisEnCours: number,
): Promise<Record<string, number>> {
  try {
    const [campagnesR, produitsR] = await Promise.all([
      supabase
        .from("marketing_actions")
        .select("montant_centimes")
        .eq("company_id", companyId)
        .eq("type", "reseaux_sociaux")
        .eq("mois_jeu", moisEnCours),
      supabase
        .from("company_products")
        .select("product_id")
        .eq("company_id", companyId)
        .gt("prix_vente_directe_centimes", 0),
    ]);
    if (campagnesR.error || produitsR.error) return {};
    const montants = ((campagnesR.data ?? []) as { montant_centimes: number }[]).map((c) => Number(c.montant_centimes));
    if (montants.length === 0) return {};
    const produits = ((produitsR.data ?? []) as { product_id: string }[]).map((p) => p.product_id);
    return achatsReseauxParProduit(montants, moisEnCours, produits, reglesReseauxDepuisParametres(chargerParametresV1()));
  } catch {
    return {};
  }
}

/** Additionne deux tables « clients par produit ». */
export function additionnerClients(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): Record<string, number> {
  const sortie: Record<string, number> = { ...a };
  for (const [p, n] of Object.entries(b)) sortie[p] = (sortie[p] ?? 0) + n;
  return sortie;
}

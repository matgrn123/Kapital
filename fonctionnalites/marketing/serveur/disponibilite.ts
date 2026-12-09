import type { SupabaseClient } from "@supabase/supabase-js";
import { clientsRecuperes, disponibiliteDepuisDonnees, type RuptureConcurrent } from "@kapital/engine";
import { additionnerClients, chargerAchatsReseaux } from "./reseaux.js";

// Ticket « Disponibilité » : les clients qu'un concurrent de la même gamme n'a pas pu servir le
// mois dernier se répartissent entre les autres vendeurs du produit et le reste du marché.
// Lecture en base, calcul par la règle pure. En cas d'erreur, aucun client récupéré : on ne
// bloque jamais l'avance du temps pour ça.

type Embarque<T> = T | T[] | null;
const un = <T,>(x: Embarque<T>): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

/**
 * Clients en plus pour la vente en ligne de ce mois, par produit : ceux qu'un concurrent n'a pas pu
 * servir (ticket « Disponibilité ») et, depuis le ticket « Réseaux sociaux », les achats faits après
 * un clic sur une campagne du mois.
 */
export async function chargerClientsRecuperes(
  supabase: SupabaseClient,
  companyId: string,
  gamme: string,
  moisEnCours: number,
): Promise<Record<string, number>> {
  const [concurrents, reseaux] = await Promise.all([
    chargerClientsConcurrents(supabase, companyId, gamme, moisEnCours),
    chargerAchatsReseaux(supabase, companyId, moisEnCours),
  ]);
  return additionnerClients(concurrents, reseaux);
}

async function chargerClientsConcurrents(
  supabase: SupabaseClient,
  companyId: string,
  gamme: string,
  moisEnCours: number,
): Promise<Record<string, number>> {
  try {
    const { data: moi, error } = await supabase.from("companies").select("world_id").eq("id", companyId).maybeSingle();
    const monde = (moi as { world_id?: string } | null)?.world_id;
    if (error || !monde) return {};
    const [rupturesR, vendeursR] = await Promise.all([
      supabase
        .from("brand_state")
        .select("company_id, disponibilite, companies!inner(world_id, gamme)")
        .eq("companies.world_id", monde)
        .eq("companies.gamme", gamme)
        .neq("company_id", companyId)
        .not("disponibilite", "is", null),
      supabase
        .from("company_products")
        .select("company_id, product_id, prix_vente_directe_centimes, companies!inner(world_id, gamme, statut)")
        .eq("companies.world_id", monde)
        .eq("companies.gamme", gamme)
        .neq("companies.statut", "liquidee")
        .gt("prix_vente_directe_centimes", 0),
    ]);
    if (rupturesR.error || vendeursR.error) return {};
    const concurrents: RuptureConcurrent[] = [];
    for (const l of (rupturesR.data ?? []) as unknown as Array<{ company_id: string; disponibilite: unknown }>) {
      const dispo = disponibiliteDepuisDonnees(l.disponibilite);
      if (dispo) concurrents.push({ entreprise: l.company_id, gamme, dispo });
    }
    if (concurrents.length === 0) return {};
    const vendeursParProduit: Record<string, string[]> = {};
    const produitsVendus: string[] = [];
    for (const l of (vendeursR.data ?? []) as unknown as Array<{ company_id: string; product_id: string; companies: Embarque<unknown> }>) {
      if (!un(l.companies)) continue;
      (vendeursParProduit[l.product_id] ??= []).push(l.company_id);
      if (l.company_id === companyId) produitsVendus.push(l.product_id);
    }
    return clientsRecuperes({ entreprise: companyId, gamme, produitsVendus }, concurrents, vendeursParProduit, moisEnCours);
  } catch {
    return {};
  }
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { chargerParametresV1 } from "@kapital/content";
import {
  bonusFrequentationBoutique,
  campagneReserveeDepuisDonnees,
  reglesAffichageDepuisParametres,
  type CampagneReservee,
} from "@kapital/engine";

// Ticket « Affichage urbain » : lectures pour l'avance du temps. Colonnes de la migration 0051 ;
// tant qu'elle n'est pas passée, ou en cas d'erreur, rien (on ne bloque jamais le temps).

/** Campagnes réservées qui démarrent au début du mois suivant : leur effet s'applique à la clôture. */
export async function chargerCampagnesReservees(
  supabase: SupabaseClient,
  companyId: string,
  moisEnCours: number,
): Promise<CampagneReservee[]> {
  try {
    const { data, error } = await supabase
      .from("marketing_actions")
      .select("id, effet_reserve")
      .eq("company_id", companyId)
      .eq("mois_effet", moisEnCours + 1)
      .not("effet_reserve", "is", null);
    if (error) return [];
    const sortie: CampagneReservee[] = [];
    for (const l of (data ?? []) as { id: string; effet_reserve: unknown }[]) {
      const c = campagneReserveeDepuisDonnees(l.id, l.effet_reserve);
      if (c) sortie.push(c);
    }
    return sortie;
  } catch {
    return [];
  }
}

/**
 * Hausse de fréquentation de chaque boutique ce mois-ci, grâce aux campagnes d'affichage qui
 * agissent ce mois-ci autour d'elle (clé : identifiant du point de vente).
 */
export async function chargerBonusAffichageBoutiques(
  supabase: SupabaseClient,
  companyId: string,
  moisEnCours: number,
  boutiques: readonly { readonly id: string; readonly passantsParJour: number }[],
): Promise<Record<string, number>> {
  if (boutiques.length === 0) return {};
  try {
    const { data, error } = await supabase
      .from("marketing_actions")
      .select("details")
      .eq("company_id", companyId)
      .eq("type", "affichage_metro")
      .eq("mois_effet", moisEnCours);
    if (error) return {};
    const contacts: Record<string, number> = {};
    for (const l of (data ?? []) as { details: unknown }[]) {
      const d = (l.details ?? {}) as { boutique?: unknown; contacts?: unknown };
      const n = Number(d.contacts);
      if (typeof d.boutique !== "string" || !Number.isFinite(n) || n <= 0) continue;
      contacts[d.boutique] = (contacts[d.boutique] ?? 0) + n;
    }
    const r = reglesAffichageDepuisParametres(chargerParametresV1());
    const sortie: Record<string, number> = {};
    for (const b of boutiques) {
      const bonus = bonusFrequentationBoutique(contacts[b.id] ?? 0, b.passantsParJour, r);
      if (bonus > 0) sortie[b.id] = bonus;
    }
    return sortie;
  } catch {
    return {};
  }
}

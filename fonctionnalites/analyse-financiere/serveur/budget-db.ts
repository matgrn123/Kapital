import type { SupabaseClient } from "@supabase/supabase-js";
import { moisDe } from "../regles/budget";
import { PARAMETRES_ANALYSE as P } from "../regles/parametres";

export async function lireBudget(admin: SupabaseClient, userId: string, maintenant = new Date()) {
  const mois = moisDe(maintenant);
  const [{ data: usages }, { data: reglages }] = await Promise.all([
    admin.from("af_usage_ia").select("cout_centimes_usd").eq("user_id", userId).eq("mois", mois),
    admin.from("af_reglages").select("plafond_mensuel_centimes_usd").eq("user_id", userId).maybeSingle(),
  ]);
  const depenseMois = ((usages ?? []) as Array<{ cout_centimes_usd: number }>).reduce((s, u) => s + u.cout_centimes_usd, 0);
  const plafond = (reglages?.plafond_mensuel_centimes_usd as number | undefined) ?? P.plafondMensuelDefaut.valeur;
  return { mois, depenseMois, plafond };
}

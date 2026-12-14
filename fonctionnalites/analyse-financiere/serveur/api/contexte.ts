import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { creerClientServeur } from "../../../../apps/web/lib/supabase/server";

// Contexte commun des routes de l'analyse financière : utilisateur connecté + client
// serveur. Chaque requête filtre TOUJOURS sur user_id (la clé de service ignore la RLS).

export type ContexteAnalyse = { readonly userId: string; readonly admin: SupabaseClient };

export async function chargerContexteAnalyse(): Promise<ContexteAnalyse | NextResponse> {
  const session = await creerClientServeur();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !cle) return NextResponse.json({ error: "Variables Supabase manquantes." }, { status: 500 });
  return { userId: user.id, admin: createClient(url, cle) };
}

export const estErreur = (c: ContexteAnalyse | NextResponse): c is NextResponse => c instanceof NextResponse;

export async function lireCorps<T>(request: Request, schema: ZodType<T>): Promise<{ ok: true; corps: T } | { ok: false; reponse: NextResponse }> {
  let brut: unknown;
  try { brut = await request.json(); } catch { brut = null; }
  const r = schema.safeParse(brut);
  if (!r.success) {
    return { ok: false, reponse: NextResponse.json({ error: "Requête invalide.", details: r.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`) }, { status: 400 }) };
  }
  return { ok: true, corps: r.data };
}

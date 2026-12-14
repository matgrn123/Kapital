import { NextResponse } from "next/server";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsCours } from "../schema";

// Cours saisi à la main. Une API de cours pourra venir plus tard derrière une interface.
export async function POST(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsCours);
  if (!l.ok) return l.reponse;
  const c = l.corps;
  const { data: soc } = await ctx.admin.from("af_societes").select("id").eq("id", c.societeId).eq("user_id", ctx.userId).maybeSingle();
  if (!soc) return NextResponse.json({ error: "Société introuvable." }, { status: 404 });
  const { error } = await ctx.admin.from("af_cours").upsert(
    { user_id: ctx.userId, societe_id: c.societeId, date_cours: c.dateCours, cours_centimes: c.coursCentimes },
    { onConflict: "societe_id,date_cours" },
  );
  if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

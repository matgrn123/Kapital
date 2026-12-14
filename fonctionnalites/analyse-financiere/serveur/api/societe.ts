import { NextResponse } from "next/server";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsSociete } from "../schema";

export async function POST(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsSociete);
  if (!l.ok) return l.reponse;
  const { data, error } = await ctx.admin
    .from("af_societes")
    .upsert({ user_id: ctx.userId, nom: l.corps.nom, ticker: l.corps.ticker ?? null, isin: l.corps.isin ?? null }, { onConflict: "user_id,nom" })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ id: data.id });
}

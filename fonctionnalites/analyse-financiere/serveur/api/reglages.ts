import { NextResponse } from "next/server";
import { lireBudget } from "../budget-db";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsReglages } from "../schema";

export async function GET() {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const [budget, { data }] = await Promise.all([
    lireBudget(ctx.admin, ctx.userId),
    ctx.admin.from("af_reglages").select("criteres, hypotheses_dcf").eq("user_id", ctx.userId).maybeSingle(),
  ]);
  return NextResponse.json({ ...budget, criteres: data?.criteres ?? [], hypothesesDcf: data?.hypotheses_dcf ?? {} });
}

export async function PUT(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsReglages);
  if (!l.ok) return l.reponse;
  const c = l.corps;
  const ligne: Record<string, unknown> = { user_id: ctx.userId, updated_at: new Date().toISOString() };
  if (c.plafondMensuelCentimesUsd !== undefined) ligne.plafond_mensuel_centimes_usd = c.plafondMensuelCentimesUsd;
  if (c.criteres !== undefined) ligne.criteres = c.criteres;
  if (c.hypothesesDcf !== undefined) ligne.hypotheses_dcf = c.hypothesesDcf;
  const { error } = await ctx.admin.from("af_reglages").upsert(ligne, { onConflict: "user_id" });
  if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

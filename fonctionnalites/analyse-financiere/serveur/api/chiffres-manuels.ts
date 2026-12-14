import { NextResponse } from "next/server";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsChiffres } from "../schema";

// Saisie manuelle des chiffres clés (centimes entiers). Écrase la source « manuel » seulement :
// des chiffres lus dans un ESEF ne sont jamais remplacés en silence.
export async function POST(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsChiffres);
  if (!l.ok) return l.reponse;
  const c = l.corps;
  const { data: soc } = await ctx.admin.from("af_societes").select("id").eq("id", c.societeId).eq("user_id", ctx.userId).maybeSingle();
  if (!soc) return NextResponse.json({ error: "Société introuvable." }, { status: 404 });
  const { data: existant } = await ctx.admin.from("af_chiffres").select("source").eq("societe_id", c.societeId).eq("exercice", c.exercice).maybeSingle();
  if (existant?.source === "esef") {
    return NextResponse.json({ error: "Cet exercice vient d'un fichier ESEF : il n'est pas remplacé par une saisie manuelle.", code: "esef_prioritaire" }, { status: 409 });
  }
  const { error } = await ctx.admin.from("af_chiffres").upsert(
    { user_id: ctx.userId, societe_id: c.societeId, exercice: c.exercice, source: "manuel", chiffres: c.chiffres, updated_at: new Date().toISOString() },
    { onConflict: "societe_id,exercice" },
  );
  if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

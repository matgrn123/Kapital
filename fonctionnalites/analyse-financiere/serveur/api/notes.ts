import { NextResponse } from "next/server";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsNotes } from "../schema";

// Notes saisies à la main pour une société (multiples des concurrents, opérations des
// dirigeants, chiffres lus dans le DEU). Aucune IA, aucune connexion externe.
export async function PUT(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsNotes);
  if (!l.ok) return l.reponse;
  const c = l.corps;
  const { data: soc } = await ctx.admin.from("af_societes").select("id").eq("id", c.societeId).eq("user_id", ctx.userId).maybeSingle();
  if (!soc) return NextResponse.json({ error: "Société introuvable." }, { status: 404 });
  const { error } = await ctx.admin.from("af_notes_societe").upsert(
    { user_id: ctx.userId, societe_id: c.societeId, concurrents: c.concurrents, dirigeants: c.dirigeants, chiffres_texte: c.chiffresTexte, updated_at: new Date().toISOString() },
    { onConflict: "societe_id" },
  );
  if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { lireEsef } from "../../regles/esef";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsLireEsef } from "../schema";

// Lit le fichier ESEF déposé (aucune IA) et enregistre les chiffres des deux derniers exercices.
export async function POST(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsLireEsef);
  if (!l.ok) return l.reponse;
  const { data: doc } = await ctx.admin.from("af_documents").select("id, societe_id, type, chemin_storage").eq("id", l.corps.documentId).eq("user_id", ctx.userId).maybeSingle();
  if (!doc || doc.type !== "esef") return NextResponse.json({ error: "Document ESEF introuvable." }, { status: 404 });
  const { data: fichier, error: errDl } = await ctx.admin.storage.from("analyse-financiere").download(doc.chemin_storage as string);
  if (errDl || !fichier) return NextResponse.json({ error: "Fichier illisible dans le stockage." }, { status: 500 });
  let resultat;
  try {
    resultat = lireEsef(await fichier.text());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Fichier ESEF illisible." }, { status: 422 });
  }
  for (const ex of resultat.exercices) {
    const { exercice, source: _source, ...chiffres } = ex;
    const { error } = await ctx.admin.from("af_chiffres").upsert(
      { user_id: ctx.userId, societe_id: doc.societe_id, exercice, source: "esef", document_id: doc.id, chiffres, updated_at: new Date().toISOString() },
      { onConflict: "societe_id,exercice" },
    );
    if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  }
  return NextResponse.json({ exercices: resultat.exercices.map((e) => e.exercice), manquants: resultat.manquants, devise: resultat.devise });
}

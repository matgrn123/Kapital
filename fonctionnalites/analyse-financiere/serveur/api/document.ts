import { NextResponse } from "next/server";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsDocument } from "../schema";

// Le fichier est déjà envoyé dans Storage par le navigateur (dossier <user_id>/...). La route
// vérifie le dossier et la société, puis classe le document par société et exercice.
export async function POST(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsDocument);
  if (!l.ok) return l.reponse;
  const c = l.corps;
  if (!c.chemin.startsWith(`${ctx.userId}/`) || c.chemin.includes("..")) {
    return NextResponse.json({ error: "Chemin de fichier invalide." }, { status: 400 });
  }
  const { data: soc } = await ctx.admin.from("af_societes").select("id").eq("id", c.societeId).eq("user_id", ctx.userId).maybeSingle();
  if (!soc) return NextResponse.json({ error: "Société introuvable." }, { status: 404 });
  const { data, error } = await ctx.admin
    .from("af_documents")
    .upsert(
      { user_id: ctx.userId, societe_id: c.societeId, exercice: c.exercice, type: c.type, chemin_storage: c.chemin, nom_fichier: c.nomFichier, sha256: c.sha256, taille_octets: c.tailleOctets },
      { onConflict: "user_id,sha256" },
    )
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: "Enregistrement impossible." }, { status: 500 });
  return NextResponse.json({ id: data.id });
}

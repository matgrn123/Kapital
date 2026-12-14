import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import { coutCentimes, decisionBudget, estimerCoutAnalyse, moisDe } from "../../regles/budget";
import { PARAMETRES_ANALYSE as P } from "../../regles/parametres";
import { htmlVersPages } from "../../regles/html-texte";
import { choisirPages, type PageTexte } from "../../regles/tri-pdf";
import { lireBudget } from "../budget-db";
import { analyserTexteDeu, ErreurAnalyse } from "../claude";
import { chargerContexteAnalyse, estErreur, lireCorps } from "./contexte";
import { corpsAnalyser } from "../schema";

// Analyse du texte d'un DEU. Ordre : cache (hash) → tri des pages → estimation → budget
// → confirmation de l'utilisateur → appel Claude → enregistrement des tokens → cache.
export async function POST(request: Request) {
  const ctx = await chargerContexteAnalyse();
  if (estErreur(ctx)) return ctx;
  const l = await lireCorps(request, corpsAnalyser);
  if (!l.ok) return l.reponse;

  const { data: doc } = await ctx.admin.from("af_documents").select("id, type, sha256, chemin_storage").eq("id", l.corps.documentId).eq("user_id", ctx.userId).maybeSingle();
  if (!doc || doc.type !== "deu") return NextResponse.json({ error: "DEU introuvable." }, { status: 404 });

  const { data: cache } = await ctx.admin.from("af_analyses_texte").select("resultat, created_at").eq("user_id", ctx.userId).eq("sha256", doc.sha256).maybeSingle();
  if (cache && !l.corps.relancer) return NextResponse.json({ deja: true, analyse: cache.resultat, coutCentimes: 0 });

  const { data: fichier, error: errDl } = await ctx.admin.storage.from("analyse-financiere").download(doc.chemin_storage as string);
  if (errDl || !fichier) return NextResponse.json({ error: "Fichier illisible dans le stockage." }, { status: 500 });
  // PDF : pages réelles. HTML/xHTML : sections (sauts de page CSS ou tranches de texte).
  const estHtml = /\.(x?html?)$/i.test(doc.chemin_storage as string);
  let pages: PageTexte[];
  try {
    let toutes: PageTexte[];
    if (estHtml) {
      toutes = htmlVersPages(await fichier.text());
    } else {
      const pdf = await getDocumentProxy(new Uint8Array(await fichier.arrayBuffer()));
      const { text } = await extractText(pdf, { mergePages: false });
      toutes = text.map((t, i) => ({ numero: i + 1, texte: t }));
    }
    pages = choisirPages(toutes, P.pagesMaxEnvoyees.valeur);
  } catch {
    return NextResponse.json({ error: estHtml ? "Fichier HTML illisible." : "PDF illisible." }, { status: 422 });
  }
  if (pages.length === 0) {
    return NextResponse.json({ error: estHtml ? "Aucune section utile trouvée dans ce fichier." : "Aucune page utile trouvée dans ce PDF (PDF scanné ?)." }, { status: 422 });
  }

  const estimation = estimerCoutAnalyse(pages.length);
  const budget = await lireBudget(ctx.admin, ctx.userId);
  const decision = decisionBudget({ depenseMois: budget.depenseMois, plafond: budget.plafond, estimation: estimation.coutCentimes });
  if (!decision.autorise) return NextResponse.json({ error: decision.raison, code: "plafond_atteint", ...budget }, { status: 402 });
  if (!l.corps.confirmer) {
    return NextResponse.json({ besoinConfirmation: true, pagesEnvoyees: pages.length, estimationCentimesUsd: estimation.coutCentimes, ...budget });
  }

  const enregistrerUsage = async (u: { entree: number; sortie: number; cacheLecture: number }) =>
    ctx.admin.from("af_usage_ia").insert({
      user_id: ctx.userId, document_id: doc.id, modele: P.modele.valeur,
      tokens_entree: u.entree, tokens_sortie: u.sortie, tokens_cache_lecture: u.cacheLecture,
      cout_centimes_usd: coutCentimes(u), mois: moisDe(new Date()),
    });
  try {
    const r = await analyserTexteDeu(pages);
    await enregistrerUsage(r.usage);
    await ctx.admin.from("af_analyses_texte").upsert(
      { user_id: ctx.userId, document_id: doc.id, sha256: doc.sha256, modele: P.modele.valeur, resultat: r.analyse },
      { onConflict: "user_id,sha256" },
    );
    return NextResponse.json({ deja: false, analyse: r.analyse, pagesRetirees: r.retirees, coutCentimes: coutCentimes(r.usage) });
  } catch (e) {
    if (e instanceof ErreurAnalyse) {
      await enregistrerUsage(e.usage); // appel facturé même si la réponse est inutilisable
      return NextResponse.json({ error: e.message }, { status: 502 });
    }
    return NextResponse.json({ error: "Appel à l'IA impossible." }, { status: 502 });
  }
}

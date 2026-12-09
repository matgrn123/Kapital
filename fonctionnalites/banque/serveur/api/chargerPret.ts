import { NextResponse } from "next/server";
import { pretDepuisLigne, type LignePret, type Pret, type StatutEntreprise } from "@kapital/engine";
import type { ContexteAction } from "../../../../apps/web/lib/api-helpers";

// Chantier B : lit le prêt demandé (de la société du joueur seulement) et le statut de la
// société, pour les actions rembourser-pret et reporter-echeance.

export type PretCharge = {
  readonly pret: Pret;
  readonly statutEntreprise: StatutEntreprise;
};

export async function chargerPretDuJoueur(
  ctx: ContexteAction,
  pretId: unknown,
): Promise<PretCharge | NextResponse> {
  if (typeof pretId !== "string" || pretId.length === 0) {
    return NextResponse.json({ error: "Prêt non précisé.", code: "pret_invalide" }, { status: 400 });
  }
  const [pretR, companyR] = await Promise.all([
    ctx.supabaseAdmin.from("loans").select("*").eq("id", pretId).eq("company_id", ctx.companyId).maybeSingle(),
    ctx.supabaseAdmin.from("companies").select("statut").eq("id", ctx.companyId).maybeSingle(),
  ]);
  if (pretR.error) {
    return NextResponse.json({ error: "Prêt introuvable.", code: "pret_invalide" }, { status: 400 });
  }
  const ligne = pretR.data as (LignePret & { statut?: string }) | null;
  if (!ligne) {
    return NextResponse.json({ error: "Prêt introuvable.", code: "pret_invalide" }, { status: 404 });
  }
  if (ligne.statut && ligne.statut !== "actif") {
    return NextResponse.json({ error: "Ce prêt est déjà soldé ou en défaut.", code: "pret_inactif" }, { status: 400 });
  }
  const statut = (companyR.data as { statut?: StatutEntreprise } | null)?.statut ?? "active";
  return { pret: pretDepuisLigne(ligne), statutEntreprise: statut };
}

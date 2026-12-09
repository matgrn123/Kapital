import { NextResponse } from "next/server";
import { centimes, meilleureOffre, reponsesPreteurs, verifierDemandeOffre, type ModeRemboursement, type ObjetPret } from "@kapital/engine";
import { chargerEmprunteur, preteursV1, reglesOffresV1, reglesPretV1 } from "@kapital/server";
import { chargerContexte, estErreurAction, refuserSiVerrouille } from "../../../../apps/web/lib/api-helpers";

// Banque, chantier C : déposer une demande aux cinq prêteurs. La demande fixe l'instant de départ
// des délais de réponse et garde les négociations ; elle remplace la demande ouverte précédente.
// Les offres sont recalculées par le moteur à chaque affichage et à la signature.

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "demande_pret");
  if (verrou) return verrou;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const demande = { objet: body["objet"], montant: body["montant"], dureeMois: body["dureeMois"], mode: body["mode"] ?? "amortissable" };
  const reglesPret = reglesPretV1();
  const verif = verifierDemandeOffre(demande, reglesPret);
  if (!verif.ok) return NextResponse.json({ error: verif.message, code: verif.code }, { status: 400 });
  const d = {
    objet: demande.objet as ObjetPret,
    montant: centimes(demande.montant as number),
    dureeMois: demande.dureeMois as number,
    mode: demande.mode as ModeRemboursement,
  };

  const emprunteur = await chargerEmprunteur(ctx.supabaseAdmin, {
    entrepriseId: ctx.companyId,
    tresorerie: ctx.companyTresorerie,
    moisDecouvertConsecutifs: ctx.companyMoisDecouvert,
    moisCourant: ctx.moisCourant,
  });
  const regles = reglesOffresV1();
  const reponses = reponsesPreteurs(d, emprunteur.situation, preteursV1(), {
    estrAnnuel: emprunteur.estrAnnuel,
    reglesPret,
    regles,
  });

  const maintenant = new Date();
  // Une seule demande ouverte à la fois : la précédente est annulée.
  await ctx.supabaseAdmin
    .from("loan_requests")
    .update({ statut: "annulee" })
    .eq("company_id", ctx.companyId)
    .eq("statut", "ouverte");
  const { data, error } = await ctx.supabaseAdmin
    .from("loan_requests")
    .insert({
      company_id: ctx.companyId,
      objet: d.objet,
      montant_centimes: d.montant,
      duree_mois: d.dureeMois,
      mode: d.mode,
      mois_jeu: ctx.moisCourant,
      cree_le: maintenant.toISOString(),
      expire_le: new Date(maintenant.getTime() + regles.validiteHeures * 3_600_000).toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: `Demande non enregistrée : ${error?.message ?? "erreur inconnue"}.` }, { status: 500 });
  }

  const nbOffres = reponses.filter((r) => r.statut === "offre").length;
  const meilleure = meilleureOffre(reponses);
  return NextResponse.json({
    ok: true,
    demandeId: (data as { id: string }).id,
    nbOffres,
    meilleurPreteur: meilleure?.preteurId ?? null,
  });
}

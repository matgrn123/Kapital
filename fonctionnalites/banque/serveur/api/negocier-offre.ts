import { NextResponse } from "next/server";
import { centimes, leviersPossibles, negocier, reponsePreteur } from "@kapital/engine";
import {
  chargerEmprunteur,
  demandeDepuisLigne,
  lireCorpsNegociation,
  preteursV1,
  reglesOffresV1,
  reglesPretV1,
} from "@kapital/server";
import { chargerContexte, estErreurAction, refuserSiVerrouille } from "../../../../apps/web/lib/api-helpers";

// Banque, chantier C : une tentative de négociation par prêteur et par demande, sur le taux ou
// sur les garanties. Le serveur recalcule l'offre, tire le résultat (déterministe : graine
// société + prêteur + levier + mois) et l'enregistre une seule fois.

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "demande_pret");
  if (verrou) return verrou;

  const corps = lireCorpsNegociation(await request.json().catch(() => null));
  if (!corps) return NextResponse.json({ error: "Demande de négociation invalide." }, { status: 400 });
  const preteur = preteursV1().find((p) => p.id === corps.preteurId);
  if (!preteur) return NextResponse.json({ error: "Prêteur inconnu." }, { status: 400 });

  const { data: ligne } = await ctx.supabaseAdmin
    .from("loan_requests")
    .select("*")
    .eq("id", corps.demandeId)
    .eq("company_id", ctx.companyId)
    .eq("statut", "ouverte")
    .maybeSingle();
  const demande = demandeDepuisLigne(ligne as Record<string, unknown> | null);
  if (!demande || demande.expireLeMs <= Date.now()) {
    return NextResponse.json({ error: "Cette demande n'est plus valable : dépose une nouvelle demande." }, { status: 410 });
  }
  if (demande.negociations[preteur.id]) {
    return NextResponse.json({ error: `Tu as déjà négocié avec ${preteur.nom} sur cette demande.`, code: "deja_negocie" }, { status: 409 });
  }

  const emprunteur = await chargerEmprunteur(ctx.supabaseAdmin, {
    entrepriseId: ctx.companyId,
    tresorerie: ctx.companyTresorerie,
    moisDecouvertConsecutifs: ctx.companyMoisDecouvert,
    moisCourant: ctx.moisCourant,
  });
  const regles = reglesOffresV1();
  const reponse = reponsePreteur(
    { objet: demande.objet, montant: centimes(demande.montant), dureeMois: demande.dureeMois, mode: demande.mode },
    emprunteur.situation,
    preteur,
    { estrAnnuel: emprunteur.estrAnnuel, reglesPret: reglesPretV1(), regles },
  );
  if (reponse.statut === "refus") {
    return NextResponse.json({ error: reponse.refus.message, code: reponse.refus.code }, { status: 400 });
  }
  const levier = leviersPossibles(reponse.offre, preteur).find((l) => l.levier === corps.levier);
  if (!levier?.possible) {
    return NextResponse.json({ error: levier?.effet ?? "Levier impossible.", code: "levier_impossible" }, { status: 400 });
  }

  const resultat = negocier({
    entrepriseId: ctx.companyId,
    moisCourant: ctx.moisCourant,
    preteur,
    lettre: emprunteur.note.lettre,
    relation: reponse.offre.relation,
    levier: corps.levier,
    regles: regles.negociation,
  });
  const { data: enregistre, error } = await ctx.supabaseAdmin.rpc("enregistrer_negociation_pret", {
    p_demande_id: demande.id,
    p_company_id: ctx.companyId,
    p_preteur_id: preteur.id,
    p_resultat: resultat,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (enregistre !== true) {
    return NextResponse.json({ error: `Tu as déjà négocié avec ${preteur.nom} sur cette demande.`, code: "deja_negocie" }, { status: 409 });
  }
  return NextResponse.json({ ok: true, ...resultat });
}

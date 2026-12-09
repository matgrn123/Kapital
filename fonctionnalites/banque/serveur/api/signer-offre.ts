import { NextResponse } from "next/server";
import { chargerParametresV1 } from "@kapital/content";
import { centimes, instantSignaturePossible, reponsePreteur } from "@kapital/engine";
import {
  chargerEmprunteur,
  demandeDepuisLigne,
  lireCorpsSignature,
  preteursV1,
  reglesOffresV1,
  reglesPretV1,
} from "@kapital/server";
import { chargerContexte, estErreurAction, refuserSiVerrouille } from "../../../../apps/web/lib/api-helpers";

// Banque, chantier C : signer l'offre d'un prêteur. Le navigateur n'envoie que la demande, le
// prêteur et les sûretés facultatives acceptées : le serveur recalcule l'offre (note, taux,
// échéancier, frais, sûretés) à partir de la situation du moment, vérifie le délai de réponse,
// puis signer_offre_pret enregistre tout dans une seule transaction (migration 0048).

const heure = (ms: number) =>
  new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "demande_pret");
  if (verrou) return verrou;

  const corps = lireCorpsSignature(await request.json().catch(() => null));
  if (!corps) return NextResponse.json({ error: "Demande de signature invalide." }, { status: 400 });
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
  const maintenant = new Date();
  if (!demande || demande.expireLeMs <= maintenant.getTime()) {
    return NextResponse.json({ error: "Cette demande n'est plus valable : dépose une nouvelle demande." }, { status: 410 });
  }
  const possibleA = instantSignaturePossible(demande.creeLeMs, preteur);
  if (possibleA > maintenant.getTime()) {
    return NextResponse.json(
      { error: `${preteur.nom} étudie encore ton dossier : signature possible à ${heure(possibleA)}.`, code: "delai_en_cours", possibleA },
      { status: 409 },
    );
  }

  const emprunteur = await chargerEmprunteur(ctx.supabaseAdmin, {
    entrepriseId: ctx.companyId,
    tresorerie: ctx.companyTresorerie,
    moisDecouvertConsecutifs: ctx.companyMoisDecouvert,
    moisCourant: ctx.moisCourant,
  });
  const negociation = demande.negociations[preteur.id];
  const reponse = reponsePreteur(
    { objet: demande.objet, montant: centimes(demande.montant), dureeMois: demande.dureeMois, mode: demande.mode },
    emprunteur.situation,
    preteur,
    { estrAnnuel: emprunteur.estrAnnuel, reglesPret: reglesPretV1(), regles: reglesOffresV1() },
    {
      suretesChoisies: corps.suretesChoisies,
      ...(negociation ? { negociation: { levier: negociation.levier, reussi: negociation.reussi } } : {}),
    },
  );
  if (reponse.statut === "refus") {
    return NextResponse.json(
      { error: `Ta situation a changé : ${reponse.refus.message} ${reponse.refus.conseil}`, code: reponse.refus.code },
      { status: 400 },
    );
  }
  const offre = reponse.offre;

  const minutesParMoisJeu = chargerParametresV1()["temps_minutes_reelles_par_mois_jeu"]?.valeur;
  if (!minutesParMoisJeu || minutesParMoisJeu <= 0) {
    return NextResponse.json({ error: "Paramètre de temps manquant." }, { status: 500 });
  }
  const lignes = offre.echeancier.map((ech) => ({
    numero: ech.numero,
    mensualite_centimes: ech.montant,
    interets_centimes: ech.interets,
    amortissement_centimes: ech.amortissement,
    capital_restant_apres_centimes: ech.capitalRestantApres,
    instant_prevu: new Date(maintenant.getTime() + ech.numero * minutesParMoisJeu * 60_000).toISOString(),
  }));
  const suretesRetenues = offre.suretes.filter((s) => s.obligatoire || offre.suretesChoisies.includes(s.type));

  const { data: idPret, error } = await ctx.supabaseAdmin.rpc("signer_offre_pret", {
    p_company_id: ctx.companyId,
    p_demande_id: demande.id,
    p_preteur_id: preteur.id,
    p_objet: offre.objet,
    p_mode: offre.mode,
    p_capital_centimes: offre.montant,
    p_taux_annuel: offre.tauxAnnuel,
    p_duree_mois: offre.dureeMois,
    p_mois_jeu: ctx.moisCourant,
    p_instant_debut: maintenant.toISOString(),
    p_plafond_endettement_centimes: offre.plafondEndettement,
    p_echeancier: lignes,
    p_frais_dossier_centimes: offre.fraisDossier,
    p_cout_suretes_centimes: offre.coutSuretes,
    p_teg: offre.teg,
    p_suretes: suretesRetenues,
    p_covenants: offre.covenants,
    p_libelle_frais: `Frais de dossier et garanties (${preteur.nom})`,
  });
  if (error) {
    const concurrent = error.message.startsWith("endettement_excessif") || error.code === "KP422";
    const dejaSignee = error.message.startsWith("demande_deja_signee") || error.code === "KP409";
    return NextResponse.json(
      {
        error: concurrent
          ? "Ton endettement a changé pendant la signature : le plafond du prêteur est atteint."
          : dejaSignee
            ? "Cette demande a déjà été signée."
            : error.message,
      },
      { status: concurrent || dejaSignee ? 409 : 500 },
    );
  }
  return NextResponse.json({
    ok: true,
    id: idPret,
    preteur: preteur.nom,
    tauxAnnuel: offre.tauxAnnuel,
    montantRecu: offre.montantRecu,
    mensualite: offre.mensualite,
  });
}

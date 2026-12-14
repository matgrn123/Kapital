import { NextResponse } from "next/server";
import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import {
  acheterLocal,
  apportMinimal,
  centimes,
  decisionLocation,
  moisJeu,
  parametresAchatDepuis,
  reglesPretDepuis,
} from "@kapital/engine";
import { chargerContexte, estErreurAction, refuserSiVerrouille } from "../../../../apps/web/lib/api-helpers";

// AE-6 : achat d'un local (atelier, usine ou bureau) à crédit, dans la petite ou la grande ville.
// Le prix et l'entretien viennent du catalogue des bâtiments (selon la ville), l'apport minimal, les
// frais d'achat et les durées des paramètres, le prêt suit les règles de l'objet « immobilier »
// (AE-4). Le moteur décide (decisionLocation, acheterLocal) ; la fonction SQL acheter_local (0051)
// enregistre le prêt, son échéancier, le local et les écritures (512/164, 213/512 avec les frais,
// 2135/512 pour l'aménagement) dans une seule transaction.
// 3D-7 : une société peut détenir plusieurs locaux ; chaque achat crée un nouveau local.

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "achat_local");
  if (verrou) return verrou;

  let body: { batimentId?: unknown; ville?: unknown; apportCentimes?: unknown; dureeMois?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // corps absent : bâtiment par défaut, apport et durée par défaut
  }
  const params = chargerParametresV1();
  const choix = decisionLocation({
    mode: "acheter",
    batimentId: body.batimentId,
    ville: body.ville,
    etapeEntreprise: ctx.companyEtape,
    catalogue: chargerBatimentsV1(),
    params,
  });
  if (!choix.ok) {
    return NextResponse.json({ error: choix.message, code: choix.code }, { status: choix.status });
  }
  const { batiment, prix } = choix;
  const apport = body.apportCentimes === undefined ? undefined : Number(body.apportCentimes);
  const dureePret = body.dureeMois === undefined ? undefined : Number(body.dureeMois);
  if ((apport !== undefined && !Number.isInteger(apport)) || (dureePret !== undefined && !Number.isInteger(dureePret))) {
    return NextResponse.json({ error: "Apport ou durée invalide.", code: "montant_invalide" }, { status: 400 });
  }

  const { data: prets } = await ctx.supabaseAdmin
    .from("loans")
    .select("capital_restant_centimes")
    .eq("company_id", ctx.companyId)
    .eq("statut", "actif");
  const detteEnCours = ((prets ?? []) as Array<{ capital_restant_centimes: number }>).reduce(
    (s, p) => s + Number(p.capital_restant_centimes),
    0,
  );

  const regles = reglesPretDepuis(params);
  // €STR du mois : dernière valeur connue ; à défaut, la valeur de secours des paramètres.
  const aujourdhui = new Date();
  const { data: estrLigne } = await ctx.supabaseAdmin
    .from("market_data")
    .select("valeur")
    .eq("donnee", "estr_annuel")
    .lte("date_effet", aujourdhui.toISOString().slice(0, 10))
    .order("date_effet", { ascending: false })
    .limit(1)
    .maybeSingle();
  const estrLu = Number((estrLigne as { valeur?: unknown } | null)?.valeur);
  const estr = Number.isFinite(estrLu) ? estrLu : regles.estrDeSecoursAnnuel;

  const minutesParMoisJeu = params["temps_minutes_reelles_par_mois_jeu"]?.valeur;
  if (!minutesParMoisJeu || minutesParMoisJeu <= 0) {
    return NextResponse.json({ error: "Paramètre de temps manquant." }, { status: 500 });
  }

  const decision = acheterLocal({
    idEntreprise: ctx.companyId,
    mois: moisJeu(ctx.moisCourant),
    batiment: {
      id: batiment.id,
      surfaceM2: batiment.surface_m2,
      prixAchat: prix.prixAchat,
      chargesMensuelles: prix.chargesMensuelles,
      amenagement: prix.amenagement,
    },
    apport: apport === undefined ? undefined : centimes(apport),
    dureePretMois: dureePret,
    tauxEstrAnnuel: estr,
    tresorerie: centimes(ctx.companyTresorerie),
    detteEnCours: centimes(detteEnCours),
    moisDecouvertConsecutifs: ctx.companyMoisDecouvert,
    params,
  });
  if (!decision.ok) {
    return NextResponse.json(
      { error: decision.message, code: decision.code, manqueCentimes: decision.manque },
      { status: 400 },
    );
  }

  const lignes = decision.echeancier.map((ech) => ({
    numero: ech.numero,
    mensualite_centimes: ech.montant,
    interets_centimes: ech.interets,
    amortissement_centimes: ech.amortissement,
    capital_restant_apres_centimes: ech.capitalRestantApres,
    instant_prevu: new Date(aujourdhui.getTime() + ech.numero * minutesParMoisJeu * 60_000).toISOString(),
  }));

  const { data: idLocal, error } = await ctx.supabaseAdmin.rpc("acheter_local", {
    p_company_id: ctx.companyId,
    p_batiment_id: batiment.id,
    p_surface_m2: batiment.surface_m2,
    p_prix_centimes: prix.prixAchat,
    p_apport_centimes: decision.apport,
    p_apport_minimal_centimes: apportMinimal(prix.prixAchat, parametresAchatDepuis(params)),
    p_charges_centimes: prix.chargesMensuelles,
    p_nombre_machines: choix.nombreMachines,
    p_duree_amortissement_mois: decision.achat.dureeAmortissementMois,
    p_mois_jeu: ctx.moisCourant,
    p_taux_annuel: decision.tauxAnnuel,
    p_duree_pret_mois: decision.dureePretMois,
    p_instant_debut: aujourdhui.toISOString(),
    p_plafond_endettement_centimes: decision.plafondEndettement,
    p_echeancier: lignes,
    p_categorie: choix.categorie,
    p_ville: choix.ville,
    p_frais_acquisition_centimes: decision.fraisAcquisition,
    p_amenagement_centimes: decision.amenagement,
    p_largeur_grille: batiment.grille.largeur,
    p_hauteur_grille: batiment.grille.hauteur,
    p_entree_x: batiment.grille.entree_x,
    p_entree_y: batiment.grille.entree_y,
  });
  if (error) {
    if (error.code === "KP402") {
      return NextResponse.json(
        { error: "Votre trésorerie a changé pendant la demande : elle ne couvre plus l'apport, les frais et l'aménagement.", code: "tresorerie_insuffisante" },
        { status: 400 },
      );
    }
    if (error.code === "KP422") {
      const code = error.message.startsWith("apport_insuffisant") ? "apport_insuffisant" : "endettement_excessif";
      return NextResponse.json(
        { error: "Votre situation a changé pendant la demande : apport ou plafond d'endettement non respecté.", code },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    id: idLocal,
    categorie: choix.categorie,
    ville: choix.ville,
    apportCentimes: decision.apport,
    fraisAcquisitionCentimes: decision.fraisAcquisition,
    amenagementCentimes: decision.amenagement,
    sortieTresorerieCentimes: decision.sortieTresorerie,
    pretCentimes: decision.montantPret,
    tauxAnnuel: decision.tauxAnnuel,
  });
}

import { NextResponse } from "next/server";
import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { centimes, coutEntreeBail, decisionLocation, moisJeu, nouveauBail } from "@kapital/engine";
import { chargerContexte, estErreurAction, refuserSiVerrouille } from "../../../../apps/web/lib/api-helpers";
import { eurosTexte } from "../../../../noyau/regles/types/euros";

// Louer un local (atelier, usine ou bureau) dans la petite ou la grande ville. Le moteur décide
// (decisionLocation : quel local, quel prix, quelle étape) ; le dépôt de garantie, la caution
// bancaire et l'aménagement sont calculés par nouveauBail / coutEntreeBail. La fonction SQL
// signer_bail (0051) enregistre le local et les trois écritures (275, 275, 2135) dans une seule
// transaction et revérifie la trésorerie sous verrou.
// 3D-7 : une société peut louer plusieurs locaux ; chaque bail crée un nouveau local.

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "louer_atelier");
  if (verrou) return verrou;

  let body: { batimentId?: unknown; ville?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // corps absent : petit atelier en petite ville
  }

  const params = chargerParametresV1();
  const decision = decisionLocation({
    mode: "louer",
    batimentId: body.batimentId,
    ville: body.ville,
    etapeEntreprise: ctx.companyEtape,
    catalogue: chargerBatimentsV1(),
    params,
  });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.message, code: decision.code }, { status: decision.status });
  }
  const { batiment, prix } = decision;

  const bail = nouveauBail({
    loyerMensuel: prix.loyerMensuel,
    chargesMensuelles: prix.chargesMensuelles,
    amenagement: prix.amenagement,
    moisSignature: moisJeu(ctx.moisCourant),
    params,
  });
  const entree = coutEntreeBail(bail);
  if (ctx.companyTresorerie < entree.total) {
    const manque = entree.total - ctx.companyTresorerie;
    return NextResponse.json(
      {
        error: `Trésorerie insuffisante : l'entrée coûte ${eurosTexte(centimes(entree.total))} (dépôt ${eurosTexte(entree.depot)}, caution ${eurosTexte(entree.caution)}, aménagement ${eurosTexte(entree.amenagement)}) ; il manque ${eurosTexte(centimes(manque))}.`,
        code: "depot_insuffisant",
        entreeCentimes: entree.total,
        depotGarantieCentimes: entree.depot,
        cautionCentimes: entree.caution,
        amenagementCentimes: entree.amenagement,
        manqueCentimes: manque,
      },
      { status: 400 },
    );
  }

  const { data: idLocal, error } = await ctx.supabaseAdmin.rpc("signer_bail", {
    p_company_id: ctx.companyId,
    p_batiment_id: batiment.id,
    p_surface_m2: batiment.surface_m2,
    p_loyer_centimes: prix.loyerMensuel,
    p_charges_centimes: prix.chargesMensuelles,
    p_depot_centimes: entree.depot,
    p_nombre_machines: decision.nombreMachines,
    p_mois_jeu: ctx.moisCourant,
    p_categorie: decision.categorie,
    p_ville: decision.ville,
    p_caution_centimes: entree.caution,
    p_amenagement_centimes: entree.amenagement,
    p_largeur_grille: batiment.grille.largeur,
    p_hauteur_grille: batiment.grille.hauteur,
    p_entree_x: batiment.grille.entree_x,
    p_entree_y: batiment.grille.entree_y,
  });
  if (error) {
    if (error.code === "KP402") {
      return NextResponse.json(
        { error: "Votre trésorerie a changé pendant la demande : elle ne couvre plus l'entrée.", code: "depot_insuffisant" },
        { status: 400 },
      );
    }
    if (error.code === "KP400") {
      return NextResponse.json({ error: "Demande de bail invalide.", code: "bail_invalide" }, { status: 400 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    id: idLocal,
    categorie: decision.categorie,
    ville: decision.ville,
    depotGarantieCentimes: entree.depot,
    cautionCentimes: entree.caution,
    amenagementCentimes: entree.amenagement,
    entreeCentimes: entree.total,
  });
}

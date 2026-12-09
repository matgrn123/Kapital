import { NextResponse } from "next/server";
import { chargerParametresV1 } from "@kapital/content";
import {
  aleaMarketing,
  centimes,
  coefficientsMarketingDepuisParametres,
  fluxImage,
  imageDepuisDonnees,
  malusPromotionExcessive,
  reglesImageDepuisParametres,
  reglesSuiviMarqueDepuisParametres,
  verifierActionMarketing,
  coherence as coherenceMessage,
  estMessageCampagne,
  multiplicateurCoherence,
  PRIX_REFERENCE_PAR_GAMME_FALLBACK,
  realiteDepuisCatalogue,
  reglesCoherenceDepuisParametres,
  tirerScandale,
  affichagesAchetes,
  effetReseaux,
  notorieteApresCampagne,
  porteeCampagne,
  reglesReseauxDepuisParametres,
  campagneAffichage,
  effetAffichage,
  effetImage,
  estReseauAffichage,
  montantEquivalentAffichage,
  reglesAffichageDepuisParametres,
  verifierCampagneAffichage,
  type ChoixAffichage,
} from "@kapital/engine";
import { chargerScoreEsg } from "../esg";
import { COMPTE_MARKETING, estActionMarketing, marqueApresAction } from "../../../../apps/web/lib/marketing";
import {
  chargerContexte,
  ecrireEcritures,
  estErreurAction,
  refuserSiVerrouille,
} from "../../../../apps/web/lib/api-helpers";

/** Préfixe des écritures marketing : sert aussi à compter les actions du mois (rang de l'aléa). */
const PREFIXE_ECRITURE = "marketing_";
/** Libellé des écritures d'une promotion : sert à compter les promotions récentes. */
const LIBELLE_PROMOTION = "Marketing : promotion";

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "action_marketing");
  if (verrou) return verrou;

  const body = (await request.json()) as {
    type?: string;
    montantCentimes?: number;
    message?: string;
    /** Ticket « Affichage urbain » : la campagne choisie (le prix en découle). */
    affichage?: { reseau?: string; affiches?: number; semaines?: number; reservee?: boolean; autourBoutique?: boolean };
  };
  // Ticket « Cohérence » : message choisi en un clic ; sans message (ancien écran), « tendance ».
  const message = body.message === undefined ? "tendance" : body.message;
  if (!estMessageCampagne(message)) {
    return NextResponse.json({ error: "Message de campagne inconnu." }, { status: 400 });
  }
  const type = body.type ?? "";
  let montant = body.montantCentimes ?? 0;
  if (!estActionMarketing(type)) {
    return NextResponse.json({ error: "Type d'action inconnu." }, { status: 400 });
  }
  // Ticket « Affichage urbain » : réseau, affiches, semaines ; le prix est calculé par le moteur.
  const reglesAffichage = reglesAffichageDepuisParametres(chargerParametresV1());
  let choixAffichage: ChoixAffichage | null = null;
  let boutiqueVisee: string | null = null;
  if (type === "affichage_metro") {
    const a = body.affichage ?? {};
    if (!estReseauAffichage(a.reseau)) {
      return NextResponse.json({ error: "Choisis un réseau d'affichage." }, { status: 400 });
    }
    choixAffichage = {
      reseau: a.reseau,
      affiches: Number(a.affiches),
      semaines: Number(a.semaines),
      reservee: a.reservee === true,
    };
    const regle = verifierCampagneAffichage(choixAffichage, ctx.companyEtape, reglesAffichage);
    if (!regle.ok) {
      return NextResponse.json(
        { error: regle.message, code: regle.code },
        { status: regle.code === "etape_insuffisante" ? 403 : 400 },
      );
    }
    montant = campagneAffichage(choixAffichage, reglesAffichage).prix;
    if (a.autourBoutique === true) {
      const { data: pdv } = await ctx.supabaseAdmin
        .from("points_de_vente")
        .select("id")
        .eq("company_id", ctx.companyId)
        .eq("statut", "actif")
        .maybeSingle();
      if (!pdv) {
        return NextResponse.json({ error: "Tu n'as pas de boutique ouverte autour de laquelle afficher." }, { status: 400 });
      }
      boutiqueVisee = (pdv as { id: string }).id;
    }
  }
  if (!Number.isInteger(montant) || montant <= 0) {
    return NextResponse.json({ error: "Montant invalide." }, { status: 400 });
  }
  const params = chargerParametresV1();
  const coefficients = coefficientsMarketingDepuisParametres(params);
  // Règles de l'action, calculées par le moteur (les mêmes que l'aperçu et la validation serveur) :
  // montant minimum (400), étape de l'affichage dans le métro (403, comme les autres verrous).
  const regles = verifierActionMarketing({ action: type, montant, etape: ctx.companyEtape, coefficients });
  if (!regles.ok) {
    return NextResponse.json(
      { error: regles.message, code: regles.code },
      { status: regles.code === "etape_insuffisante" ? 403 : 400 },
    );
  }
  if (montant > ctx.companyTresorerie) {
    return NextResponse.json(
      {
        error: `Trésorerie insuffisante (manque ${((montant - ctx.companyTresorerie) / 100).toFixed(2)} €).`,
      },
      { status: 400 },
    );
  }

  // Aléa (influenceurs) : graine déterministe société + mois de jeu + rang de l'action dans le mois.
  // Le rang est le nombre d'actions marketing déjà passées au grand livre ce mois-ci.
  let alea = 1;
  let rang = 0;
  {
    const { count, error: errRang } = await ctx.supabaseAdmin
      .from("ledger_entries")
      .select("ecriture_id", { count: "exact", head: true })
      .eq("company_id", ctx.companyId)
      .eq("mois_jeu", ctx.moisCourant)
      .eq("compte", COMPTE_MARKETING)
      .eq("sens", "debit")
      .like("ecriture_id", `${PREFIXE_ECRITURE}%`);
    if (errRang) {
      return NextResponse.json({ error: errRang.message }, { status: 500 });
    }
    rang = count ?? 0;
    if (coefficients.actions[type].amplitudeAlea > 0) {
      alea = aleaMarketing(type, coefficients, { societe: ctx.companyId, mois: ctx.moisCourant, rang });
    }
  }

  // Cohérence entre le message et ce que la marque vend (qualité et prix du catalogue, score ESG) :
  // elle multiplie l'effet de l'action (0 si démenti, jusqu'à +20 % si tenu) et peut déclencher un
  // scandale, tiré par graine et révélé 1 à 3 mois plus tard (clôture de ce mois-là).
  const reglesCoherence = reglesCoherenceDepuisParametres(params);
  const { data: catalogue } = await ctx.supabaseAdmin
    .from("company_products")
    .select("qualite_visee, prix_vente_directe_centimes")
    .eq("company_id", ctx.companyId);
  const esg = await chargerScoreEsg(ctx.supabaseAdmin, ctx.companyId, ctx.moisCourant, params);
  const realite = realiteDepuisCatalogue(
    ((catalogue ?? []) as { qualite_visee: number; prix_vente_directe_centimes: number }[]).map((p) => ({
      qualite: Number(p.qualite_visee),
      prixDirect: Number(p.prix_vente_directe_centimes),
    })),
    PRIX_REFERENCE_PAR_GAMME_FALLBACK[ctx.companyGamme],
    esg?.total ?? null,
  );
  const niveauCoherence = coherenceMessage(message, realite, reglesCoherence);
  const multiplicateur = multiplicateurCoherence(niveauCoherence, reglesCoherence);
  const moisScandale = tirerScandale(niveauCoherence, { societe: ctx.companyId, mois: ctx.moisCourant, rang }, reglesCoherence);
  // L'effet tiré (aléa des influenceurs) et la cohérence se multiplient.
  const aleaEffectif = alea * multiplicateur;

  // Marque actuelle
  const { data: marque } = await ctx.supabaseAdmin
    .from("brand_state")
    // Toutes les colonnes : l'image (migration 0047) est lue dès que la migration est passée.
    .select("*")
    .eq("company_id", ctx.companyId)
    .maybeSingle();
  const noto0 = (marque?.notoriete as number | undefined) ?? 0;
  const desi0 = (marque?.desirabilite as number | undefined) ?? 0;

  // Effet calculé par le moteur (table des coefficients marketing_* des paramètres).
  let { notoriete: nouvelleNoto, desirabilite: nouvelleDesi } = marqueApresAction(
    { notoriete: noto0, desirabilite: desi0 },
    type,
    montant,
    params,
    aleaEffectif,
  );
  // Ticket « Réseaux sociaux » : le budget achète des affichages au prix du mois (saison), les
  // campagnes du mois s'additionnent avant l'effet (saturation), et une part de la notoriété gagnée
  // rejoint la réserve qui s'efface vite (brand_state.notoriete_reseaux, migration 0050).
  const reglesReseaux = reglesReseauxDepuisParametres(params);
  let notorieteReseaux: number | null = null;
  let portee = null as ReturnType<typeof porteeCampagne> | null;
  if (type === "reseaux_sociaux") {
    const { data: duMois } = await ctx.supabaseAdmin
      .from("marketing_actions")
      .select("montant_centimes")
      .eq("company_id", ctx.companyId)
      .eq("type", "reseaux_sociaux")
      .eq("mois_jeu", ctx.moisCourant);
    const dejaAffichages = ((duMois ?? []) as { montant_centimes: number }[]).reduce(
      (s, a) => s + affichagesAchetes(Number(a.montant_centimes), ctx.moisCourant, reglesReseaux),
      0,
    );
    portee = porteeCampagne(montant, ctx.moisCourant, reglesReseaux);
    const effet = effetReseaux(dejaAffichages, portee.affichages, coefficients, reglesReseaux, aleaEffectif);
    const reserve0 = Number((marque as { notoriete_reseaux?: unknown } | null)?.notoriete_reseaux ?? 0);
    const apres = notorieteApresCampagne(
      { notoriete: noto0, notorieteReseaux: Number.isFinite(reserve0) ? reserve0 : 0 },
      effet.deltaNotoriete,
      reglesReseaux,
    );
    nouvelleNoto = apres.notoriete;
    notorieteReseaux = apres.notorieteReseaux;
    nouvelleDesi = Math.max(0, Math.min(100, desi0 + effet.deltaDesirabilite));
  }
  // Affichage : l'effet suit les contacts. Réservée, la campagne démarre le mois suivant : la marque
  // ne bouge pas maintenant, l'effet est enregistré et appliqué à la clôture de ce mois.
  const campagne = choixAffichage ? campagneAffichage(choixAffichage, reglesAffichage) : null;
  let effetReserve: { notoriete: number; desirabilite: number; image: unknown } | null = null;
  if (choixAffichage && campagne) {
    const effet = effetAffichage(campagne.contacts, choixAffichage.reseau, reglesAffichage, aleaEffectif);
    if (choixAffichage.reservee) {
      nouvelleNoto = noto0;
      nouvelleDesi = desi0;
      effetReserve = {
        notoriete: effet.deltaNotoriete,
        desirabilite: effet.deltaDesirabilite,
        image: effetImage(
          {
            action: "affichage_metro",
            montant: montantEquivalentAffichage(campagne.contacts, reglesAffichage),
            alea: aleaEffectif,
          },
          reglesImageDepuisParametres(params),
          coefficients,
        ),
      };
    } else {
      nouvelleNoto = Math.max(0, Math.min(100, noto0 + effet.deltaNotoriete));
      nouvelleDesi = Math.max(0, Math.min(100, desi0 + effet.deltaDesirabilite));
    }
  }

  // Promotions trop fréquentes : au-delà du seuil sur la fenêtre (mois en cours compris), chaque
  // nouvelle promotion coûte des points de désirabilité en plus (ticket « Désirabilité », 8 déc.).
  let malusPromotion = 0;
  if (type === "promotion") {
    const suivi = reglesSuiviMarqueDepuisParametres(params);
    const { count, error: errPromo } = await ctx.supabaseAdmin
      .from("ledger_entries")
      .select("ecriture_id", { count: "exact", head: true })
      .eq("company_id", ctx.companyId)
      .gte("mois_jeu", ctx.moisCourant - suivi.fenetrePromotionsMois + 1)
      .eq("compte", COMPTE_MARKETING)
      .eq("sens", "debit")
      .eq("libelle", LIBELLE_PROMOTION);
    if (errPromo) {
      return NextResponse.json({ error: errPromo.message }, { status: 500 });
    }
    malusPromotion = malusPromotionExcessive(count ?? 0, suivi);
  }
  const desiFinale = Math.max(0, nouvelleDesi - malusPromotion);

  // Insertion de l'action (l'aléa n'est enregistré que pour les actions qui en ont un : migration 0042).
  const { data: actionCreee, error: errAction } = await ctx.supabaseAdmin
    .from("marketing_actions")
    .insert({
      company_id: ctx.companyId,
      type,
      montant_centimes: montant,
      ...(coefficients.actions[type].amplitudeAlea > 0 ? { alea } : {}),
    })
    .select("id")
    .single();
  if (errAction) {
    return NextResponse.json({ error: errAction.message }, { status: 500 });
  }
  // Message, cohérence et scandale (migration 0049) : mise à jour séparée et non bloquante, pour
  // que l'action reste valable tant que la migration n'est pas passée.
  await ctx.supabaseAdmin
    .from("marketing_actions")
    .update({ message, coherence: niveauCoherence, mois_jeu: ctx.moisCourant, mois_scandale: moisScandale })
    .eq("id", (actionCreee as { id: string }).id);
  // Affichage (migration 0051) : détail, mois où la campagne agit, effet réservé. Non bloquant.
  if (choixAffichage && campagne) {
    await ctx.supabaseAdmin
      .from("marketing_actions")
      .update({
        details: { ...choixAffichage, contacts: campagne.contacts, ...(boutiqueVisee ? { boutique: boutiqueVisee } : {}) },
        mois_effet: choixAffichage.reservee ? ctx.moisCourant + 1 : ctx.moisCourant,
        ...(effetReserve ? { effet_reserve: effetReserve } : {}),
      })
      .eq("id", (actionCreee as { id: string }).id);
  }

  // Mise à jour de la marque
  const { error: errBrand } = await ctx.supabaseAdmin
    .from("brand_state")
    .upsert(
      {
        company_id: ctx.companyId,
        notoriete: nouvelleNoto,
        desirabilite: desiFinale,
      },
      { onConflict: "company_id" },
    );
  if (errBrand) {
    return NextResponse.json({ error: errBrand.message }, { status: 500 });
  }

  // Image perçue (ticket du 8 déc.) : l'action pousse ses axes tout de suite, comme les jauges.
  // Mise à jour séparée et non bloquante : tant que la migration 0047 n'est pas passée, la colonne
  // n'existe pas et l'action reste valable sans image.
  const imageAvant = imageDepuisDonnees((marque as { image?: unknown } | null)?.image);
  const imageApres = fluxImage(
    imageAvant,
    0,
    // Affichage : l'image suit les contacts (montant équivalent) ; réservée, elle attend la clôture.
    effetReserve
      ? []
      : [
          {
            action: type,
            montant: campagne ? montantEquivalentAffichage(campagne.contacts, reglesAffichage) : centimes(montant),
            alea: aleaEffectif,
          },
        ],
    null,
    reglesImageDepuisParametres(params),
    coefficients,
  );
  await ctx.supabaseAdmin.from("brand_state").update({ image: imageApres }).eq("company_id", ctx.companyId);
  // Notoriété éphémère des réseaux (migration 0050) : même principe, non bloquant.
  if (notorieteReseaux !== null) {
    await ctx.supabaseAdmin
      .from("brand_state")
      .update({ notoriete_reseaux: notorieteReseaux })
      .eq("company_id", ctx.companyId);
  }

  // Écriture comptable : 623 (publicité, relations publiques) débit, 512 (banque) crédit,
  // pour le montant total (honoraires d'agence compris).
  try {
    await ecrireEcritures(ctx.supabaseAdmin, {
      companyId: ctx.companyId,
      ecritureId: `${PREFIXE_ECRITURE}${Date.now()}`,
      moisJeu: ctx.moisCourant,
      libelle: `Marketing : ${type}`,
      lignes: [
        { compte: COMPTE_MARKETING, sens: "debit", montant_centimes: montant },
        { compte: "512", sens: "credit", montant_centimes: montant },
      ],
    });
  } catch (ex) {
    const message = ex instanceof Error ? ex.message : "Erreur écriture.";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    alea,
    notoriete: nouvelleNoto - noto0,
    desirabilite: desiFinale - desi0,
    malusPromotion,
    coherence: niveauCoherence,
    multiplicateur,
    ...(portee ? { portee } : {}),
    ...(campagne ? { campagne, reservee: choixAffichage?.reservee === true } : {}),
  });
}

import { NextResponse } from "next/server";
import { chargerParametresV1 } from "@kapital/content";
import { reglesCoherenceDepuisParametres } from "@kapital/engine";
import {
  chargerContexte,
  ecrireEcritures,
  estErreurAction,
  refuserSiVerrouille,
} from "../../../../apps/web/lib/api-helpers";

/** Libellé de l'écriture : l'écran Marketing s'en sert pour savoir quand date la dernière étude. */
export const LIBELLE_ETUDE_MARCHE = "Étude de marché";

/**
 * Ticket « Cohérence » : une étude de marché (compte 617, Études et recherches) montre pendant
 * quelques mois l'avertissement avant chaque campagne et les jauges exactes de la marque.
 */
export async function POST() {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;
  const verrou = refuserSiVerrouille(ctx, "action_marketing");
  if (verrou) return verrou;

  const cout = reglesCoherenceDepuisParametres(chargerParametresV1()).coutEtudeMarche;
  if (cout > ctx.companyTresorerie) {
    return NextResponse.json(
      { error: `Trésorerie insuffisante (manque ${((cout - ctx.companyTresorerie) / 100).toFixed(2)} €).` },
      { status: 400 },
    );
  }
  try {
    await ecrireEcritures(ctx.supabaseAdmin, {
      companyId: ctx.companyId,
      ecritureId: `etude_marche_${Date.now()}`,
      moisJeu: ctx.moisCourant,
      libelle: LIBELLE_ETUDE_MARCHE,
      lignes: [
        { compte: "617", sens: "debit", montant_centimes: cout },
        { compte: "512", sens: "credit", montant_centimes: cout },
      ],
    });
  } catch (ex) {
    const message = ex instanceof Error ? ex.message : "Erreur écriture.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, cout });
}

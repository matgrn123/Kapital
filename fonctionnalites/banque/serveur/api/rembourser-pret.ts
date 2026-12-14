import { NextResponse } from "next/server";
import { simulerRemboursementAnticipe, type ModeAnticipe } from "@kapital/engine";
import { reglesRemboursementV1 } from "./reglesRemboursement";
import { chargerContexte, estErreurAction } from "../../../../apps/web/lib/api-helpers";
import { chargerPretDuJoueur } from "./chargerPret";
import { argumentsOperation, messageErreurOperation, operationAnticipe } from "./operationPret";

// Chantier B : remboursement anticipé, total ou partiel. Le moteur chiffre tout
// (simulerRemboursementAnticipe) ; la fonction SQL appliquer_operation_pret (0047) enregistre
// l'écriture, le prêt, l'échéancier et l'événement en une transaction, après avoir revérifié
// sous verrou la version du prêt, son capital et la trésorerie.

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;

  const body = (await request.json().catch(() => ({}))) as {
    pretId?: unknown;
    total?: unknown;
    montantCentimes?: unknown;
    mode?: unknown;
    /** Indemnité affichée au joueur : si elle a changé, on ne prélève pas sans le prévenir. */
    indemniteAttendue?: unknown;
  };
  const charge = await chargerPretDuJoueur(ctx, body.pretId);
  if (charge instanceof NextResponse) return charge;
  const mode: ModeAnticipe = body.mode === "mensualite" ? "mensualite" : "duree";
  const total = body.total === true;
  const montant = typeof body.montantCentimes === "number" ? body.montantCentimes : undefined;

  const simulation = simulerRemboursementAnticipe(
    charge.pret,
    { total, ...(montant !== undefined ? { montant } : {}), mode },
    { mois: ctx.moisCourant, tresorerie: ctx.companyTresorerie },
    reglesRemboursementV1(),
  );
  if (!simulation.ok) {
    return NextResponse.json(
      { error: simulation.message, code: simulation.code, conseil: simulation.conseil },
      { status: 400 },
    );
  }
  if (typeof body.indemniteAttendue === "number" && body.indemniteAttendue !== simulation.indemnite) {
    return NextResponse.json(
      { error: "Les conditions ont changé depuis ta simulation : vérifie les nouveaux chiffres.", code: "conditions_changees" },
      { status: 409 },
    );
  }

  const { data: version, error } = await ctx.supabaseAdmin.rpc(
    "appliquer_operation_pret",
    argumentsOperation(ctx.companyId, charge.pret, operationAnticipe(simulation, ctx.moisCourant)),
  );
  if (error) {
    const e = messageErreurOperation(error);
    return NextResponse.json({ error: e.error, code: e.code }, { status: e.status });
  }
  return NextResponse.json({
    ok: true,
    version,
    total: simulation.total,
    montant: simulation.montant,
    indemnite: simulation.indemnite,
    economieInterets: simulation.economieInterets,
    gainNet: simulation.gainNet,
    mensualiteApres: simulation.mensualiteApres,
    echeancesRestantesApres: simulation.echeancesRestantesApres,
  });
}

import { NextResponse } from "next/server";
import { evaluerReport } from "@kapital/engine";
import { chargerContexte, estErreurAction } from "../../../../apps/web/lib/api-helpers";
import { chargerEmprunteur } from "../validations/emprunteur";
import { chargerPretDuJoueur } from "./chargerPret";
import { argumentsOperation, messageErreurOperation, operationReport } from "./operationPret";
import { reglesRemboursementV1 } from "./reglesRemboursement";

// Chantier B : demande de report de l'échéance du mois. Le moteur décide (evaluerReport : accord
// chiffré ou refus motivé) ; la fonction SQL appliquer_operation_pret (0047) enregistre les
// intérêts capitalisés, les frais, le nouvel échéancier et l'événement en une transaction.

export async function POST(request: Request) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return ctx;

  const body = (await request.json().catch(() => ({}))) as { pretId?: unknown };
  const charge = await chargerPretDuJoueur(ctx, body.pretId);
  if (charge instanceof NextResponse) return charge;

  // Fusion B + C : la note de risque compte dans l'accord du report.
  const emprunteur = await chargerEmprunteur(ctx.supabaseAdmin, {
    entrepriseId: ctx.companyId,
    tresorerie: ctx.companyTresorerie,
    moisDecouvertConsecutifs: ctx.companyMoisDecouvert,
    moisCourant: ctx.moisCourant,
  });
  const decision = evaluerReport(
    charge.pret,
    { mois: ctx.moisCourant, statutEntreprise: charge.statutEntreprise, note: emprunteur.note },
    reglesRemboursementV1(),
  );
  if (!decision.ok) {
    return NextResponse.json(
      { error: decision.message, code: decision.code, conseil: decision.conseil },
      { status: 400 },
    );
  }

  const { data: version, error } = await ctx.supabaseAdmin.rpc(
    "appliquer_operation_pret",
    argumentsOperation(ctx.companyId, charge.pret, operationReport(decision, ctx.moisCourant)),
  );
  if (error) {
    const e = messageErreurOperation(error);
    return NextResponse.json({ error: e.error, code: e.code }, { status: e.status });
  }
  return NextResponse.json({
    ok: true,
    version,
    numeroReporte: decision.numeroReporte,
    coutTotal: decision.coutTotal,
    mensualiteApres: decision.mensualiteApres,
    reportsRestants: decision.reportsRestants,
  });
}

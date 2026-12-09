import { chargerContexte, estErreurAction } from "../../../../apps/web/lib/api-helpers";
import { Message } from "../../../../noyau/interface/ui";
import { lireBesoin, type LectureBesoin } from "../../serveur/besoin/lecture";
import { SimulateurBesoin } from "../besoin/SimulateurBesoin";
import type { ContexteBanque } from "../contexte";

// Chantier D : « Mon besoin ». Une question : de combien ai-je besoin, pour quoi, avec quel outil ?
// Le serveur lit la situation (grand livre, prêts) ; le moteur calcule, ici et dans le navigateur.
export async function OngletBesoin({ contexte }: { contexte: ContexteBanque }) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return null;
  let lecture: LectureBesoin;
  try {
    lecture = await lireBesoin(ctx.supabaseAdmin, {
      companyId: contexte.entrepriseId,
      moisCourant: contexte.moisCourant,
      tresorerie: contexte.tresorerie,
    });
  } catch {
    return (
      <Message ton="erreur">
        Ton besoin de financement n&apos;a pas pu être calculé pour le moment. Recharge la page dans un instant.
      </Message>
    );
  }
  return <SimulateurBesoin donnees={lecture.donnees} regles={lecture.regles} reglesPret={lecture.reglesPret} />;
}

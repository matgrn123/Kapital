import { reglesPretV1 } from "@kapital/server";
import { creerClientServeur } from "../../../../apps/web/lib/supabase/server";
import { lireEstrAnnuel } from "../../../../noyau/interface/partage/estr";
import { lireVerrou } from "../../../../noyau/interface/partage/verrou";
import type { ContexteBanque } from "../contexte";
import { FormulairePret } from "../FormulairePret";

// Chantier C (prêteurs et offres). Squelette : reprend le formulaire actuel, à remplacer.
export async function OngletEmprunter({ contexte }: { contexte: ContexteBanque }) {
  const supabase = await creerClientServeur();
  const { data: prets } = await supabase
    .from("loans")
    .select("capital_restant_centimes")
    .eq("company_id", contexte.entrepriseId)
    .eq("statut", "actif");
  const dette = ((prets ?? []) as Array<{ capital_restant_centimes: number }>).reduce(
    (s, p) => s + Number(p.capital_restant_centimes),
    0,
  );
  const regles = reglesPretV1();
  const estrAnnuel = await lireEstrAnnuel(supabase, regles.estrDeSecoursAnnuel);
  const { verrou } = await lireVerrou(supabase, contexte.entrepriseId, "demande_pret");
  return (
    <FormulairePret
      tresorerieActuelle={contexte.tresorerie}
      moisDecouvert={contexte.moisDecouvertConsecutifs}
      detteActuelle={dette}
      regles={regles}
      estrAnnuel={estrAnnuel}
      moisCourant={contexte.moisCourant}
      verrou={verrou}
    />
  );
}

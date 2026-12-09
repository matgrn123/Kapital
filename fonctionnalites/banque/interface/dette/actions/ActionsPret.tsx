import { chargerParametresV1 } from "@kapital/content";
import { pretDepuisLigne, reglesRemboursementDepuis, type LignePret, type StatutEntreprise } from "@kapital/engine";
import { creerClientServeur } from "../../../../../apps/web/lib/supabase/server";
import { PanneauActionsPret } from "./PanneauActionsPret";

// Chantier B (remboursement anticipé, report, incidents). Rendu par le chantier A dans la
// carte de chaque prêt. Signature figée ; le composant charge lui-même ce qu'il lui faut (le
// prêt, la trésorerie, le mois) et passe la main au panneau interactif, qui chiffre chaque
// option avec le moteur avant de l'envoyer au serveur.
export async function ActionsPret({ pretId }: { pretId: string }) {
  const supabase = await creerClientServeur();
  const { data: ligne } = await supabase.from("loans").select("*").eq("id", pretId).maybeSingle();
  const pretLigne = ligne as (LignePret & { statut: string; company_id: string }) | null;
  if (!pretLigne || pretLigne.statut !== "actif") return null;

  const [{ data: entreprise }, { data: monde }] = await Promise.all([
    supabase.from("companies").select("tresorerie_centimes, statut").eq("id", pretLigne.company_id).maybeSingle(),
    supabase.from("worlds").select("mois_courant").eq("etat", "actif").limit(1).maybeSingle(),
  ]);
  const e = entreprise as { tresorerie_centimes?: number; statut?: StatutEntreprise } | null;

  return (
    <PanneauActionsPret
      pret={pretDepuisLigne(pretLigne)}
      tresorerie={Number(e?.tresorerie_centimes ?? 0)}
      statutEntreprise={e?.statut ?? "active"}
      mois={Number((monde as { mois_courant?: number } | null)?.mois_courant ?? 0)}
      regles={reglesRemboursementDepuis(chargerParametresV1())}
    />
  );
}

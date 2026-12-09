import { chargerParametresV1 } from "@kapital/content";
import { pretDepuisLigne, reglesRemboursementDepuis, type LignePret, type StatutEntreprise } from "@kapital/engine";
import { chargerEmprunteur } from "@kapital/server";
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
    supabase.from("companies").select("tresorerie_centimes, statut, mois_decouvert_consecutifs").eq("id", pretLigne.company_id).maybeSingle(),
    supabase.from("worlds").select("mois_courant").eq("etat", "actif").limit(1).maybeSingle(),
  ]);
  const e = entreprise as { tresorerie_centimes?: number; statut?: StatutEntreprise; mois_decouvert_consecutifs?: number } | null;
  const mois = Number((monde as { mois_courant?: number } | null)?.mois_courant ?? 0);
  // La note de risque (chantier C) entre dans l'aperçu du report, comme côté serveur.
  const emprunteur = await chargerEmprunteur(supabase, {
    entrepriseId: pretLigne.company_id,
    tresorerie: Number(e?.tresorerie_centimes ?? 0),
    moisDecouvertConsecutifs: Number(e?.mois_decouvert_consecutifs ?? 0),
    moisCourant: mois,
  }).catch(() => null);

  return (
    <PanneauActionsPret
      pret={pretDepuisLigne(pretLigne)}
      tresorerie={Number(e?.tresorerie_centimes ?? 0)}
      statutEntreprise={e?.statut ?? "active"}
      mois={mois}
      note={emprunteur?.note}
      regles={reglesRemboursementDepuis(chargerParametresV1())}
    />
  );
}

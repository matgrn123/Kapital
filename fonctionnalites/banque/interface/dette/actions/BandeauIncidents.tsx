import { chargerParametresV1 } from "@kapital/content";
import { pretDepuisLigne, reglesRemboursementDepuis, type LignePret } from "@kapital/engine";
import { Puce } from "../../../../../noyau/interface/ui";
import { creerClientServeur } from "../../../../../apps/web/lib/supabase/server";
import { etatBandeau, libellePret, type EvenementAppel, type EvenementDecheance, type EvenementImpaye } from "./bandeau";

// Chantier B. Rendu par le chantier A en haut de l'onglet « Ma dette » : échéance impayée,
// pénalités, risque d'exigibilité. Signature figée ; null quand tout va bien.
export async function BandeauIncidents({ entrepriseId }: { entrepriseId: string }) {
  const supabase = await creerClientServeur();
  const [pretsR, entrepriseR, mondeR, impayesR] = await Promise.all([
    // « solde » : un prêt soldé par ses garanties (fusion B + D) est encore signalé le mois suivant.
    supabase.from("loans").select("*").eq("company_id", entrepriseId).in("statut", ["actif", "defaut", "solde"]),
    supabase.from("companies").select("tresorerie_centimes").eq("id", entrepriseId).maybeSingle(),
    supabase.from("worlds").select("mois_courant").eq("etat", "actif").limit(1).maybeSingle(),
    // Table de la migration 0047 : absente avant, le bandeau se contente alors des prêts.
    supabase
      .from("evenements_prets")
      .select("loan_id, mois_jeu, type, detail")
      .eq("company_id", entrepriseId)
      .in("type", ["impaye", "decheance", "suretes_appelees"])
      .order("mois_jeu", { ascending: false })
      .limit(24),
  ]);
  const lignes = (pretsR.data ?? []) as Array<LignePret & { statut: string }>;
  if (lignes.length === 0) return null;

  const evenements = impayesR.error
    ? []
    : ((impayesR.data ?? []) as Array<{ loan_id: string; mois_jeu: number; type?: string; detail: Record<string, unknown> }>);
  const impayes: EvenementImpaye[] = evenements
    .filter((e) => (e.type ?? "impaye") === "impaye")
    .map((e) => ({
      pretId: e.loan_id,
      mois: e.mois_jeu,
      montantEcheance: Number(e.detail["montantEcheance"] ?? 0),
      penalite: Number(e.detail["penalite"] ?? 0),
    }));
  const decheances: EvenementDecheance[] = evenements
    .filter((e) => e.type === "decheance")
    .map((e) => ({
      pretId: e.loan_id,
      motif: e.detail["motif"] === "covenants" ? "covenants" : "impayes",
      preleve: Number(e.detail["preleve"] ?? 0),
      resteDu: Number(e.detail["resteDu"] ?? 0),
    }));
  const appels: EvenementAppel[] = evenements
    .filter((e) => e.type === "suretes_appelees")
    .map((e) => ({
      pretId: e.loan_id,
      impute: Number(e.detail["impute"] ?? 0),
      garantPublic: Number(e.detail["garantPublic"] ?? 0),
    }));

  const etat = etatBandeau({
    prets: lignes.map((l) => ({ pret: pretDepuisLigne(l), libelle: libellePret(l.objet ?? "tresorerie"), statut: l.statut })),
    impayes,
    decheances,
    appels,
    tresorerie: Number((entrepriseR.data as { tresorerie_centimes?: number } | null)?.tresorerie_centimes ?? 0),
    mois: Number((mondeR.data as { mois_courant?: number } | null)?.mois_courant ?? 0),
    regles: reglesRemboursementDepuis(chargerParametresV1()),
  });
  if (!etat) return null;

  const dangereux = etat.niveau === "dangereux";
  return (
    <section
      role={dangereux ? "alert" : "status"}
      aria-label="Incidents de paiement"
      className={`flex flex-col gap-3 rounded-[14px] border p-4 ${
        dangereux ? "border-bad bg-bad-soft" : "border-thread bg-thread-soft"
      }`}
    >
      {etat.alertes.map((a) => (
        <div key={`${a.pretId}-${a.titre}`} className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Puce ton={a.niveau === "dangereux" ? "critique" : "alerte"}>
              <span aria-hidden="true">●</span> {a.niveau === "dangereux" ? "Dangereux" : "À surveiller"}
            </Puce>
            <h3 className="text-[0.98rem] font-bold">{a.titre}</h3>
          </div>
          <p className="text-[0.9rem]">{a.constat}</p>
          <p className={`text-[0.9rem] font-semibold ${a.niveau === "dangereux" ? "text-bad" : "text-thread"}`}>
            {a.consequence}
          </p>
          <p className="text-[0.86rem]">
            <b>Que faire :</b> {a.conseil}
          </p>
        </div>
      ))}
    </section>
  );
}

import { redirect } from "next/navigation";
import { Carte, EnTete } from "../../../noyau/interface/ui";
import { creerClientServeur } from "../../../apps/web/lib/supabase/server";
import { moisDe } from "../regles/budget";
import { PARAMETRES_ANALYSE } from "../regles/parametres";
import { AnalyseFinanciere, type DonneesAnalyse } from "./AnalyseFinanciere";

// Analyse financière : outil séparé du jeu (vraies sociétés cotées). Les données viennent de
// Supabase avec la session de l'utilisateur : la RLS ne renvoie que ses propres lignes.
export default async function PageAnalyseFinanciere() {
  const supabase = await creerClientServeur();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const mois = moisDe(new Date());
  const [soc, docs, chiffres, cours, analyses, usages, reglages, notes] = await Promise.all([
    supabase.from("af_societes").select("id, nom, ticker").order("nom"),
    supabase.from("af_documents").select("id, societe_id, exercice, type, nom_fichier, sha256").order("exercice", { ascending: false }),
    supabase.from("af_chiffres").select("societe_id, exercice, source, chiffres"),
    supabase.from("af_cours").select("societe_id, date_cours, cours_centimes").order("date_cours", { ascending: false }),
    supabase.from("af_analyses_texte").select("document_id, resultat"),
    supabase.from("af_usage_ia").select("cout_centimes_usd").eq("mois", mois),
    supabase.from("af_reglages").select("plafond_mensuel_centimes_usd, criteres, hypotheses_dcf").maybeSingle(),
    supabase.from("af_notes_societe").select("societe_id, concurrents, dirigeants, chiffres_texte"),
  ]);
  const donnees: DonneesAnalyse = {
    userId: user.id,
    societes: soc.data ?? [],
    documents: docs.data ?? [],
    chiffres: chiffres.data ?? [],
    cours: cours.data ?? [],
    analyses: analyses.data ?? [],
    depenseMois: (usages.data ?? []).reduce((s: number, u: { cout_centimes_usd: number }) => s + u.cout_centimes_usd, 0),
    plafond: reglages.data?.plafond_mensuel_centimes_usd ?? PARAMETRES_ANALYSE.plafondMensuelDefaut.valeur,
    criteres: reglages.data?.criteres ?? [],
    hypothesesDcf: reglages.data?.hypotheses_dcf ?? {},
    notes: notes.data ?? [],
    mois,
  };
  return (
    <div className="space-y-4">
      <EnTete surTitre="Marchés" titre="Analyse financière">
        Sociétés cotées réelles. Outil séparé du jeu : rien ici n'affecte votre entreprise.
      </EnTete>
      <Carte>
        <AnalyseFinanciere donnees={donnees} />
      </Carte>
    </div>
  );
}

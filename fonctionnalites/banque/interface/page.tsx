import Link from "next/link";
import { chargerEmprunteur } from "@kapital/server";
import { EnTete, FilRouge, Kpi } from "../../../noyau/interface/ui";
import { dateLisible, estIndexCalendaire, finDuMoisLisible } from "../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../apps/web/lib/formatage";
import { creerClientServeur } from "../../../apps/web/lib/supabase/server";
import { PastilleNote, texteNote } from "./emprunter/PastilleNote";
import { ONGLETS_BANQUE, estOngletBanque, type ContexteBanque, type IdOngletBanque } from "./contexte";
import { OngletBesoin } from "./onglets/OngletBesoin";
import { OngletDette } from "./onglets/OngletDette";
import { OngletEmprunter } from "./onglets/OngletEmprunter";
import { OngletGaranties } from "./onglets/OngletGaranties";

// Banque : un bandeau de situation toujours visible, puis quatre onglets qui suivent le
// parcours d'un financement (fonctionnalites/banque/CONCEPTION.md). Ce fichier est la
// coquille commune : chaque onglet est rangé dans onglets/ et appartient à un chantier.

export default async function PageBanque({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await creerClientServeur();
  const { data: entreprises } = await supabase
    .from("companies")
    .select("id, tresorerie_centimes, mois_decouvert_consecutifs")
    .limit(1);
  const entreprise = entreprises?.[0];
  if (!entreprise) return null;

  const [{ data: prets }, { data: monde }] = await Promise.all([
    supabase.from("loans").select("id, capital_restant_centimes").eq("company_id", entreprise.id).eq("statut", "actif"),
    supabase.from("worlds").select("mois_courant").eq("etat", "actif").limit(1).maybeSingle(),
  ]);
  const pretsActifs = (prets ?? []) as Array<{ id: string; capital_restant_centimes: number }>;
  const detteTotale = pretsActifs.reduce((s, p) => s + Number(p.capital_restant_centimes), 0);

  const contexte: ContexteBanque = {
    entrepriseId: entreprise.id,
    tresorerie: Number(entreprise.tresorerie_centimes),
    moisDecouvertConsecutifs: Number(entreprise.mois_decouvert_consecutifs ?? 0),
    moisCourant: Number((monde as { mois_courant?: number } | null)?.mois_courant ?? 0),
    maintenant: Date.now(),
  };

  // Bandeau : note de risque (chantier C) et prochaine échéance, tous prêts confondus.
  const [emprunteur, { data: prochaine }] = await Promise.all([
    chargerEmprunteur(supabase, {
      entrepriseId: contexte.entrepriseId,
      tresorerie: contexte.tresorerie,
      moisDecouvertConsecutifs: contexte.moisDecouvertConsecutifs,
      moisCourant: contexte.moisCourant,
    }).catch(() => null),
    pretsActifs.length > 0
      ? supabase
          .from("loan_schedules")
          .select("mensualite_centimes, instant_prevu, mois_jeu")
          .in("loan_id", pretsActifs.map((p) => p.id))
          .eq("statut", "a_venir")
          // Même date que l'onglet « Ma dette » : l'échéance tombe à la fin de son mois de jeu.
          .order("mois_jeu", { ascending: true, nullsFirst: false })
          .order("numero", { ascending: true })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const echeance = prochaine as { mensualite_centimes: number; instant_prevu: string; mois_jeu: number | null } | null;

  // Sans prêt, le joueur commence par son besoin ; avec des prêts, par sa dette.
  const demande = (await searchParams).onglet;
  const onglet: IdOngletBanque = estOngletBanque(demande) ? demande : detteTotale > 0 ? "dette" : "besoin";

  return (
    <div className="flex flex-col gap-5">
      <EnTete surTitre="Financement" titre="Banque et prêt">
        Emprunter permet d&apos;investir sans attendre, à condition de savoir ce qu&apos;on finance et ce
        que ça coûte. Pars de ton besoin, compare les prêteurs, puis suis ta dette.
      </EnTete>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          libelle="Trésorerie"
          valeur={`${formaterEuros(contexte.tresorerie)} €`}
          ton={contexte.tresorerie < 0 ? "critique" : "neutre"}
          detail="Compte 512"
        />
        <Kpi libelle="Dette restante" valeur={`${formaterEuros(detteTotale)} €`} detail="Compte 164" />
        <Kpi
          libelle="Note de risque"
          valeur={emprunteur ? <PastilleNote note={emprunteur.note} /> : "—"}
          detail={emprunteur ? `Fixe ton taux : ${texteNote(emprunteur.note)}` : "Indisponible pour le moment"}
        />
        <Kpi
          libelle="Prochaine échéance"
          valeur={echeance ? `${formaterEuros(echeance.mensualite_centimes)} €` : "—"}
          detail={
            echeance
              ? echeance.mois_jeu !== null && estIndexCalendaire(echeance.mois_jeu)
                ? finDuMoisLisible(echeance.mois_jeu, contexte.maintenant)
                : dateLisible(echeance.instant_prevu)
              : "Aucun prêt en cours"
          }
        />
      </div>

      <nav aria-label="Rubriques de la banque" className="flex gap-1 overflow-x-auto border-b border-line">
        {ONGLETS_BANQUE.map((o) => {
          const actif = o.id === onglet;
          return (
            <Link
              key={o.id}
              href={`/banque?onglet=${o.id}`}
              aria-current={actif ? "page" : undefined}
              title={o.aide}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-[0.92rem] ${
                actif ? "border-accent font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {o.libelle}
            </Link>
          );
        })}
      </nav>

      {onglet === "dette" && <OngletDette contexte={contexte} />}
      {onglet === "besoin" && <OngletBesoin contexte={contexte} />}
      {onglet === "emprunter" && <OngletEmprunter contexte={contexte} />}
      {onglet === "garanties" && <OngletGaranties contexte={contexte} />}

      <FilRouge ecran="banque" />
    </div>
  );
}

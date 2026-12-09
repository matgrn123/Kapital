import { chargerParametresV1 } from "@kapital/content";
import {
  DESCRIPTION_SURETES,
  lireSuretesStockees,
  reglesDetteDepuis,
  tableauDeBordDette,
  type TableauDeBordDette,
} from "@kapital/engine";
import { creerClientServeur } from "../../../../apps/web/lib/supabase/server";
import { EncadreNotion, Message } from "../../../../noyau/interface/ui";
import { lireDonneesDette } from "../../serveur/dette/lireDette";
import type { ContexteBanque } from "../contexte";
import { BandeauIncidents } from "../dette/actions/BandeauIncidents";
import { CalendrierEcheances } from "../dette/CalendrierEcheances";
import { CartePret } from "../dette/CartePret";
import { EtatVideDette } from "../dette/EtatVideDette";
import { eurosArrondis, libelleObjet } from "../dette/affichage";
import { VerdictDette } from "../dette/VerdictDette";

// Chantier A : « Ma dette ». Est-ce grave ? (verdict et jauges) → Combien, et quand ?
// (une carte par prêt, calendrier) → Que faire ? (actions du chantier B dans chaque carte).
// Tous les chiffres viennent du moteur (regles/dette) ; cet écran les affiche.

/** Mois à venir montrés dans le calendrier. */
const MOIS_CALENDRIER = 12;

export async function OngletDette({ contexte }: { contexte: ContexteBanque }) {
  let tableau: TableauDeBordDette;
  /** Garanties données par prêt (chantier D, colonne loans.suretes de 0048), en noms lisibles. */
  const garanties = new Map<string, string[]>();
  try {
    const supabase = await creerClientServeur();
    const { data: lignesSuretes } = await supabase.from("loans").select("*").eq("company_id", contexte.entrepriseId);
    for (const l of (lignesSuretes ?? []) as Array<{ id: string; suretes?: unknown }>) {
      garanties.set(l.id, lireSuretesStockees(l.suretes).map((x) => DESCRIPTION_SURETES[x.type].nom));
    }
    const donnees = await lireDonneesDette(supabase, contexte.entrepriseId, contexte.maintenant);
    tableau = tableauDeBordDette(
      { ...donnees, moisCourant: contexte.moisCourant, nbMoisCalendrier: MOIS_CALENDRIER },
      reglesDetteDepuis(chargerParametresV1()),
    );
  } catch {
    return (
      <Message ton="erreur">
        Ta dette n&apos;a pas pu être chargée pour le moment. Recharge la page dans un instant.
      </Message>
    );
  }

  const { synthese, enCours, soldes, calendrier, agregats, activiteAnnuelle } = tableau;

  return (
    <div className="flex flex-col gap-5">
      <BandeauIncidents entrepriseId={contexte.entrepriseId} />

      {enCours.length === 0 ? (
        <EtatVideDette />
      ) : (
        <>
          <VerdictDette
            synthese={synthese}
            activite={activiteAnnuelle}
            fondsPropres={agregats.fondsPropres}
            prochainMois={calendrier[0] ?? null}
            maintenant={contexte.maintenant}
          />

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
            <section aria-labelledby="titre-mes-prets" className="flex min-w-0 flex-col gap-3">
              <h2 id="titre-mes-prets" className="text-[1.05rem] font-bold">
                Mes prêts en cours ({enCours.length})
              </h2>
              {enCours.map((etat) => (
                <CartePret
                  key={etat.pret.id}
                  etat={etat}
                  maintenant={contexte.maintenant}
                  suretes={garanties.get(etat.pret.id) ?? []}
                />
              ))}
            </section>
            <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4">
              <CalendrierEcheances calendrier={calendrier} nbMois={MOIS_CALENDRIER} maintenant={contexte.maintenant} />
              <EncadreNotion titre="Capital ou intérêts ?">
                Chaque échéance mêle deux choses. Le <b>capital</b> rembourse ce que tu as emprunté : ta dette (164)
                et ta trésorerie (512) baissent, ton résultat ne bouge pas. Les <b>intérêts</b> sont le prix de
                l&apos;argent : une charge (661) qui réduit ton bénéfice.
              </EncadreNotion>
            </aside>
          </div>
        </>
      )}

      {soldes.length > 0 && (
        <details className="rounded-[14px] border border-line bg-surface [&_summary::-webkit-details-marker]:hidden">
          <summary className="cursor-pointer list-none px-[18px] py-3 text-[0.92rem] font-semibold hover:text-accent">
            Prêts remboursés ({soldes.length})
          </summary>
          <ul className="m-0 list-none border-t border-line px-[18px] py-2">
            {soldes.map((s) => (
              <li
                key={s.pret.id}
                className="flex flex-wrap justify-between gap-2 border-b border-dashed border-line py-2 text-[0.86rem] last:border-b-0"
              >
                <span>
                  {libelleObjet(s.pret.objet)} de {eurosArrondis(s.pret.capitalInitial)} sur {s.pret.dureeMois} mois
                </span>
                <span className="text-muted">
                  soldé · {eurosArrondis(s.interetsPayes)} d&apos;intérêts payés
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

import { relationBancaire, type HistoriquePreteur, type Preteur, type ReglesRelation } from "@kapital/engine";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { Carte, EncadreNotion, Faits, Puce } from "../../../../noyau/interface/ui";
import { delaiTexte, dureeTexte, LIBELLE_OBJET_COURT, points } from "./format";

// Banque, chantier C : fiches des prêteurs et relation bancaire, consultables à tout moment.

const TON_RELATION = { nouveau: "neutre", client: "accent", fidele: "bon", degradee: "critique" } as const;

export function FichesPreteurs({
  preteurs,
  historiques,
  reglesRelation,
}: {
  preteurs: readonly Preteur[];
  historiques: readonly HistoriquePreteur[];
  reglesRelation: ReglesRelation;
}) {
  return (
    <section aria-labelledby="titre-preteurs" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="titre-preteurs" className="text-[1.15rem] font-bold">Les prêteurs</h2>
          <p className="text-[0.86rem] text-muted">Trois banques et deux fonds. Chacun a ses goûts : à toi de les faire jouer.</p>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {preteurs.map((p) => {
          const relation = relationBancaire(historiques.find((h) => h.preteurId === p.id), p, reglesRelation);
          return (
            <Carte key={p.id} className="flex flex-col">
              <div className="flex flex-wrap items-center gap-1.5">
                <Puce ton={p.profil === "fonds" ? "alerte" : "accent"}>{p.profil === "fonds" ? "Fonds" : "Banque"}</Puce>
                <Puce ton={TON_RELATION[relation.niveau]}>{relation.libelle}</Puce>
              </div>
              <h3 className="mt-2 text-base font-bold">{p.nom}</h3>
              <p className="text-[0.84rem] text-muted">{p.accroche}</p>
              <details className="mt-2 text-[0.84rem]">
                <summary className="cursor-pointer font-semibold text-accent">Voir la fiche</summary>
                <p className="my-2">{p.description}</p>
                <Faits
                  lignes={[
                    ["Prête jusqu'à la note", p.note_max_objet_prefere ? `${p.note_max} (${p.note_max_objet_prefere} pour ${LIBELLE_OBJET_COURT[p.objet_prefere!]})` : p.note_max],
                    ["Finance", p.objets_finances.map((o) => LIBELLE_OBJET_COURT[o]).join(", ")],
                    ...(p.objet_prefere ? ([["Remise", `${points(p.remise_objet_prefere)} sur ${LIBELLE_OBJET_COURT[p.objet_prefere]}`]] as const) : []),
                    ["Montant maximal", `${formaterEuros(p.montant_max_centimes)} €`],
                    ["Durée maximale", dureeTexte(p.duree_max_mois)],
                    ["Frais de dossier", p.frais_dossier_ratio > 0 ? `${(p.frais_dossier_ratio * 100).toLocaleString("fr-FR")} % (min. ${formaterEuros(p.frais_dossier_min_centimes)} €)` : `${formaterEuros(p.frais_dossier_min_centimes)} € fixes`],
                    ["Délai de réponse", delaiTexte(p.delai_reponse_heures)],
                    ["In fine", p.in_fine ? "oui" : "non"],
                    ["Tolérance d'endettement", p.tolerance_endettement > 1 ? `${p.tolerance_endettement.toLocaleString("fr-FR")} fois le plafond habituel` : "plafond habituel"],
                    ["Ta relation", `${relation.prets} prêt${relation.prets > 1 ? "s" : ""}, ${relation.echeancesPayees} échéance${relation.echeancesPayees > 1 ? "s" : ""} payée${relation.echeancesPayees > 1 ? "s" : ""}`],
                    ["Effet sur ton taux", relation.effetTaux < 0 ? `−${points(relation.effetTaux)}` : relation.effetTaux > 0 ? `+${points(relation.effetTaux)}` : "aucun"],
                  ]}
                />
              </details>
            </Carte>
          );
        })}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <EncadreNotion titre="Banque ou fonds ?">
          Une banque prête l&apos;argent de ses dépôts : elle est prudente, pas chère, et prend son temps. Un
          fonds de dette prête l&apos;argent d&apos;investisseurs qui veulent du rendement : il accepte plus de
          risque et répond vite, mais se paie plus cher.
        </EncadreNotion>
        <EncadreNotion titre="La relation bancaire">
          Chaque échéance payée à l&apos;heure chez un prêteur fait baisser ses prochains taux et améliore tes
          chances en négociation. Un incident de paiement fait l&apos;inverse, pour longtemps.
        </EncadreNotion>
      </div>
    </section>
  );
}

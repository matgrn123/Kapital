import type { MoisCalendrierDette } from "@kapital/engine";
import { finDuMoisLisible, titreMois } from "../../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { Carte, Puce } from "../../../../noyau/interface/ui";
import { eurosArrondis, libelleObjet } from "./affichage";

// Calendrier des prochaines échéances, tous prêts confondus : ce qui sortira de la
// trésorerie à la fin de chaque mois.

export function CalendrierEcheances({
  calendrier,
  nbMois,
  maintenant,
}: {
  calendrier: readonly MoisCalendrierDette[];
  nbMois: number;
  maintenant: number;
}) {
  const total = calendrier.reduce((s, m) => s + m.total, 0);
  const interets = calendrier.reduce((s, m) => s + m.interets, 0);
  return (
    <Carte surTitre="Calendrier" titre={`Les ${nbMois} prochaines échéances`}>
      {calendrier.length === 0 ? (
        <p className="text-[0.86rem] text-muted">Aucune échéance à venir.</p>
      ) : (
        <div className="flex flex-col">
          <p className="mb-2 text-[0.8rem] text-muted">
            Payées à la fin de chaque mois, à minuit. Garde de quoi les régler en trésorerie.
          </p>
          <ol className="m-0 flex list-none flex-col p-0">
            {calendrier.map((m) => (
              <li key={m.mois} className="flex flex-col gap-0.5 border-b border-dashed border-line py-2 last:border-b-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[0.88rem] font-semibold">{titreMois(m.mois)}</span>
                  <b className={`tabular-nums ${m.enRetard ? "text-bad" : ""}`}>{formaterEuros(m.total)} €</b>
                </div>
                <div className="flex items-baseline justify-between gap-2 text-[0.76rem] text-muted">
                  <span>
                    {m.enRetard ? <Puce ton="critique">non payée</Puce> : finDuMoisLisible(m.mois, maintenant)}
                  </span>
                  <span className="whitespace-nowrap tabular-nums">dont {formaterEuros(m.interets)} € d&apos;intérêts</span>
                </div>
                {m.lignes.length > 1 && (
                  <ul className="m-0 mt-0.5 list-none p-0 text-[0.76rem] text-muted">
                    {m.lignes.map((l) => (
                      <li key={`${l.pretId}-${l.numero}`} className="flex justify-between gap-2 pl-2">
                        <span>
                          {libelleObjet(l.objet)} · n° {l.numero}
                        </span>
                        <span className="tabular-nums">{formaterEuros(l.mensualite)} €</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-line pt-2 text-[0.88rem]">
            <span className="font-bold">Total de ces échéances</span>
            <span className="text-right">
              <b className="tabular-nums">{eurosArrondis(total)}</b>
              <span className="block text-[0.76rem] text-muted">dont {eurosArrondis(interets)} d&apos;intérêts</span>
            </span>
          </div>
        </div>
      )}
    </Carte>
  );
}

import { DESCRIPTION_SURETES, ORDRE_APPEL_SURETES } from "@kapital/engine";
import { Puce } from "../../../../noyau/interface/ui";

// Chantier D : les six garanties qu'un prêteur peut demander, en une phrase chacune.

export function CatalogueSuretes() {
  return (
    <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
      {ORDRE_APPEL_SURETES.map((type) => {
        const d = DESCRIPTION_SURETES[type];
        return (
          <li key={type} className="flex flex-col gap-1.5 rounded-[12px] border border-line bg-surface p-3.5">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <b>{d.nom}</b>
              <Puce ton={d.nature === "personnelle" ? "accent" : "neutre"}>
                {d.nature === "personnelle" ? "un garant" : "un bien"}
              </Puce>
            </span>
            <span className="text-[0.86rem]">{d.phrase}</span>
            <span className="text-[0.8rem] text-muted">
              <b className="font-semibold text-bad">Si tu ne paies plus</b> : {d.risque}
            </span>
            <details className="text-[0.76rem] text-muted">
              <summary className="cursor-pointer select-none">Le texte de loi</summary>
              <p className="mt-1">{d.droit}</p>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

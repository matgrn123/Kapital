"use client";

import { DESCRIPTION_COVENANTS, DESCRIPTION_SURETES, type Covenant, type SureteExigee } from "@kapital/engine";
import { Puce } from "../../../../noyau/interface/ui";
import { euros, eurosRonds, points, seuilCovenant } from "./format";

// Chantier D. Rendu par le chantier C dans chaque offre : liste des sûretés (obligatoires et
// facultatives) et des covenants. Signature figée ; le chantier D remplit le contenu.
// `choisies` : types des sûretés facultatives acceptées ; `surChoix` absent = lecture seule.
export function SuretesOffre({
  suretes,
  covenants,
  choisies = [],
  surChoix,
}: {
  suretes: readonly SureteExigee[];
  covenants: readonly Covenant[];
  choisies?: readonly string[];
  surChoix?: (type: string, accepte: boolean) => void;
}) {
  if (suretes.length === 0 && covenants.length === 0) {
    return (
      <p className="text-[0.84rem] text-muted">
        Aucune garantie demandée : le prêteur te fait confiance sur ta seule signature.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {suretes.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted">Garanties</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {suretes.map((s) => (
              <LigneSurete
                key={s.type}
                surete={s}
                acceptee={s.obligatoire || choisies.includes(s.type)}
                surChoix={surChoix}
              />
            ))}
          </ul>
        </div>
      )}
      {covenants.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted">
            Tes engagements (covenants)
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {covenants.map((c) => (
              <li key={c.type} className="text-[0.84rem]">
                <b>{DESCRIPTION_COVENANTS[c.type].nom}</b> : {seuilCovenant(c)}.{" "}
                <span className="text-muted">{DESCRIPTION_COVENANTS[c.type].phrase}</span>
              </li>
            ))}
          </ul>
          <p className="text-[0.76rem] text-muted">
            Un mois de dépassement : avertissement. Deux mois de suite : le prêteur peut exiger tout le capital.
          </p>
        </div>
      )}
    </div>
  );
}

function LigneSurete({
  surete: s,
  acceptee,
  surChoix,
}: {
  surete: SureteExigee;
  acceptee: boolean;
  surChoix?: (type: string, accepte: boolean) => void;
}) {
  const d = DESCRIPTION_SURETES[s.type];
  const modifiable = !s.obligatoire && surChoix !== undefined;
  const entete = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <b className="text-[0.9rem]">{d.nom}</b>
      {s.obligatoire ? (
        <Puce ton="neutre">imposée</Puce>
      ) : (
        <Puce ton={acceptee ? "bon" : "accent"}>
          {acceptee ? "acceptée" : "au choix"} · −{points(s.baisseTaux)} de taux
        </Puce>
      )}
      <span className="text-[0.82rem] tabular-nums text-muted">
        couvre {eurosRonds(s.montantCouvert)}
        {s.cout > 0 && <> · frais {euros(s.cout)}</>}
      </span>
    </span>
  );
  return (
    <li
      className={`rounded-[10px] border px-3 py-2.5 ${
        acceptee ? "border-line bg-surface" : "border-dashed border-line bg-surface-2"
      }`}
    >
      {modifiable ? (
        <div className="flex flex-col gap-1">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
              checked={acceptee}
              onChange={(e) => surChoix?.(s.type, e.target.checked)}
            />
            {entete}
          </label>
          {/* Hors du label : déplier le texte de loi ne coche pas la case. */}
          <div className="flex flex-col gap-1 pl-[26px]">
            <Explication phrase={d.phrase} risque={d.risque} droit={d.droit} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {entete}
          <Explication phrase={d.phrase} risque={d.risque} droit={d.droit} />
        </div>
      )}
    </li>
  );
}

function Explication({ phrase, risque, droit }: { phrase: string; risque: string; droit: string }) {
  return (
    <>
      <span className="text-[0.84rem]">{phrase}</span>
      <span className="text-[0.8rem] text-muted">
        <b className="font-semibold text-bad">Si tu ne paies plus</b> : {risque}
      </span>
      <details className="text-[0.76rem] text-muted">
        <summary className="cursor-pointer select-none">Le texte de loi</summary>
        <p className="mt-1">{droit}</p>
      </details>
    </>
  );
}

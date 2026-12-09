import type { CleRatioDette, RatioDette } from "@kapital/engine";
import { MOTIFS, NIVEAUX, TITRES_RATIOS, positionsJauge, valeurRatio, type TonSante } from "./affichage";

// Jauge à trois zones (sain, à surveiller, dangereux), avec un repère sur la valeur.
// Le niveau est toujours écrit en toutes lettres à côté de la couleur.

export const CLASSES_TON: Readonly<Record<TonSante, { texte: string; fond: string; bordure: string }>> = {
  bon: { texte: "text-good", fond: "bg-good", bordure: "border-l-good" },
  alerte: { texte: "text-thread", fond: "bg-thread", bordure: "border-l-thread" },
  critique: { texte: "text-bad", fond: "bg-bad", bordure: "border-l-bad" },
  neutre: { texte: "text-muted", fond: "bg-muted", bordure: "border-l-line" },
};

export function JaugeRatio({
  cle,
  ratio,
  explication,
}: {
  cle: CleRatioDette;
  ratio: RatioDette;
  explication: string;
}) {
  const niveau = NIVEAUX[ratio.niveau];
  const ton = CLASSES_TON[niveau.ton];
  const inconnu = ratio.niveau === "inconnu";
  // Sans valeur (fonds propres ou résultat négatifs, ventes nulles) : le repère va au bout.
  const p = positionsJauge(ratio.valeur ?? (inconnu ? 0 : Infinity), ratio.seuils);
  const valeurTexte = ratio.valeur === null ? (inconnu ? "—" : "non calculable") : valeurRatio(cle, ratio.valeur);
  const seuilsTexte = `sain jusqu'à ${valeurRatio(cle, ratio.seuils.surveiller)}, dangereux au-delà de ${valeurRatio(cle, ratio.seuils.danger)}`;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[0.9rem] font-bold">{TITRES_RATIOS[cle]}</h3>
        <span className={`whitespace-nowrap text-[0.78rem] font-semibold ${ton.texte}`}>{niveau.mot}</span>
      </div>
      <span className={`font-display text-[1.5rem] font-extrabold leading-none tabular-nums ${inconnu ? "text-muted" : ""}`}>
        {valeurTexte}
      </span>

      <div
        className="relative mt-1 h-3"
        role="meter"
        aria-label={`${TITRES_RATIOS[cle]} : ${valeurTexte}, ${niveau.mot} (${seuilsTexte})`}
        aria-valuemin={0}
        aria-valuemax={ratio.seuils.danger * 1.5}
        aria-valuenow={ratio.valeur ?? undefined}
      >
        <div className={`flex h-full overflow-hidden rounded-full border border-line ${inconnu ? "opacity-40" : ""}`}>
          <i className="block h-full bg-good-soft" style={{ width: `${p.seuilSurveiller}%` }} />
          <i className="block h-full bg-thread-soft" style={{ width: `${p.seuilDanger - p.seuilSurveiller}%` }} />
          <i className="block h-full flex-1 bg-bad-soft" />
        </div>
        {!inconnu && (
          <i
            aria-hidden="true"
            className={`absolute top-1/2 block h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface ${ton.fond}`}
            style={{ left: `${Math.min(Math.max(p.valeur, 1.5), 98.5)}%` }}
          />
        )}
      </div>
      <div className="relative h-4 text-[0.68rem] tabular-nums text-muted" aria-hidden="true">
        <span className="absolute -translate-x-1/2" style={{ left: `${p.seuilSurveiller}%` }}>
          {valeurRatio(cle, ratio.seuils.surveiller)}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${p.seuilDanger}%` }}>
          {valeurRatio(cle, ratio.seuils.danger)}
        </span>
      </div>

      <p className="text-[0.8rem] text-muted">
        {ratio.motif !== "calcule" && ratio.motif !== "sans_dette" ? MOTIFS[ratio.motif] : explication}
      </p>
    </div>
  );
}

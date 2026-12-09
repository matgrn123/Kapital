import type { LignePlanBesoin } from "@kapital/engine";
import { libelleMoisCourt } from "../../../../apps/web/lib/cadre";

// Chantier D : trésorerie prévue en fin de chaque mois, en barres. Vert au-dessus du coussin,
// or entre zéro et le coussin, rouge sous zéro (avec la légende en mots). Affichage seulement.

const L = 640;
const H = 240;
const GAUCHE = 64;
const BAS = 30;
const HAUT = 14;

function eurosCourts(c: number): string {
  const e = c / 100;
  if (Math.abs(e) >= 10_000) return `${Math.round(e / 1000).toLocaleString("fr-FR")} k€`;
  return `${Math.round(e).toLocaleString("fr-FR")} €`;
}

export function GraphiquePlan({ lignes, coussin }: { lignes: readonly LignePlanBesoin[]; coussin: number }) {
  if (lignes.length === 0) return null;
  const valeurs = lignes.map((l) => l.tresorerieFin);
  const max = Math.max(coussin, ...valeurs, 1);
  const min = Math.min(0, ...valeurs);
  const etendue = max - min || 1;
  const y = (v: number) => HAUT + ((H - HAUT - BAS) * (max - v)) / etendue;
  const pas = (L - GAUCHE - 8) / lignes.length;
  const largeur = Math.min(34, pas * 0.62);
  const titre = `Trésorerie prévue sur ${lignes.length} mois : de ${eurosCourts(valeurs[0]!)} à ${eurosCourts(
    valeurs.at(-1)!,
  )}, au plus bas ${eurosCourts(Math.min(...valeurs))}.`;

  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${L} ${H}`} width="100%" className="min-w-[320px]" role="img" aria-label={titre}>
          {/* Zéro et coussin */}
          <line x1={GAUCHE} x2={L - 4} y1={y(0)} y2={y(0)} className="stroke-muted" strokeWidth={1} />
          <text x={GAUCHE - 6} y={y(0) + 4} textAnchor="end" className="fill-muted text-[11px]">
            0 €
          </text>
          <line
            x1={GAUCHE}
            x2={L - 4}
            y1={y(coussin)}
            y2={y(coussin)}
            className="stroke-thread"
            strokeDasharray="5 4"
            strokeWidth={1.5}
          />
          {max > 0 && (
            <text x={GAUCHE - 6} y={y(max) + 4} textAnchor="end" className="fill-muted text-[11px]">
              {eurosCourts(max)}
            </text>
          )}
          {min < 0 && (
            <text x={GAUCHE - 6} y={y(min) + 4} textAnchor="end" className="fill-bad text-[11px]">
              {eurosCourts(min)}
            </text>
          )}
          {lignes.map((l, i) => {
            const cx = GAUCHE + (i + 0.5) * pas;
            const v = l.tresorerieFin;
            const haut = Math.min(y(v), y(0));
            const hauteur = Math.max(1, Math.abs(y(v) - y(0)));
            const classe = v < 0 ? "fill-bad" : v < coussin ? "fill-thread" : "fill-good";
            const [mois, annee] = libelleMoisCourt(l.mois).split(" ");
            return (
              <g key={l.mois}>
                <title>{`${libelleMoisCourt(l.mois)} : ${eurosCourts(v)}${l.investissements > 0 ? ` (projet payé : ${eurosCourts(l.investissements)})` : ""}`}</title>
                <rect x={cx - largeur / 2} y={haut} width={largeur} height={hauteur} rx={3} className={classe} />
                {l.investissements > 0 && (
                  <circle cx={cx} cy={HAUT - 4} r={3.5} className="fill-accent">
                    <title>Projet payé ce mois-là</title>
                  </circle>
                )}
                <text x={cx} y={H - 16} textAnchor="middle" className="fill-muted text-[10.5px]">
                  {mois}
                </text>
                {(i === 0 || mois === "janv.") && annee && (
                  <text x={cx} y={H - 4} textAnchor="middle" className="fill-muted text-[9.5px]">
                    {annee}
                  </text>
                )}
              </g>
            );
          })}
          {/* Étiquette du coussin dessinée en dernier, avec un liseré, pour rester lisible sur les barres. */}
          <text
            x={L - 6}
            y={y(coussin) - 5}
            textAnchor="end"
            className="fill-thread stroke-surface text-[11px] font-semibold"
            strokeWidth={3}
            paintOrder="stroke"
          >
            coussin {eurosCourts(coussin)}
          </text>
        </svg>
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[0.76rem] text-muted">
        <Legende classe="bg-good" texte="au-dessus du coussin : sain" />
        <Legende classe="bg-thread" texte="sous le coussin : à surveiller" />
        <Legende classe="bg-bad" texte="découvert : dangereux" />
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block w-4 border-t-2 border-dashed border-thread" aria-hidden="true" /> coussin de sécurité
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden="true" /> un projet est payé
        </span>
      </figcaption>
    </figure>
  );
}

function Legende({ classe, texte }: { classe: string; texte: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className={`inline-block h-2.5 w-2.5 rounded-sm ${classe}`} aria-hidden="true" /> {texte}
    </span>
  );
}

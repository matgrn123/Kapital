import type { ProfilRemboursementDette } from "@kapital/engine";
import { libelleMoisCourt } from "../../../../apps/web/lib/cadre";
import { echelleRonde, pasEtiquettes } from "./affichage";

// Barres empilées : capital remboursé (en bas) et intérêts (en haut), par échéance ou par
// année. Les barres déjà payées sont grisées. Montants en centimes, venus du moteur.

function libelleBarre(b: ProfilRemboursementDette["barres"][number], parAnnee: boolean): string {
  if (parAnnee) return b.annee !== null ? String(b.annee) : `n° ${b.premierNumero}–${b.dernierNumero}`;
  return b.premierMois !== null ? libelleMoisCourt(b.premierMois) : `n° ${b.premierNumero}`;
}

export function GraphiqueCapitalInterets({ profil, titre }: { profil: ProfilRemboursementDette; titre: string }) {
  const { barres, parAnnee } = profil;
  if (barres.length === 0) return null;
  const L = 560;
  const H = 200;
  const gauche = 56;
  const bas = 26;
  const haut = 10;
  const echelle = echelleRonde(Math.max(...barres.map((b) => b.capital + b.interets)));
  const y = (v: number) => haut + (H - haut - bas) * (1 - Math.max(0, v) / echelle.max);
  const pasX = (L - gauche - 4) / barres.length;
  const largeur = Math.max(2, Math.min(40, pasX * 0.68));
  const pas = pasEtiquettes(barres.length);
  const euros = (c: number) => `${(c / 100).toLocaleString("fr-FR", { maximumFractionDigits: 0 })}`;

  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.76rem] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="block h-2.5 w-2.5 rounded-sm bg-accent" /> Capital remboursé
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="block h-2.5 w-2.5 rounded-sm bg-thread" /> Intérêts (le coût du prêt)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="block h-2.5 w-2.5 rounded-sm bg-accent opacity-30" /> Déjà payé
        </span>
        <span>{parAnnee ? "Par année" : "Par échéance"}, en euros</span>
      </div>
      <svg viewBox={`0 0 ${L} ${H}`} width="100%" role="img" aria-label={titre} className="h-auto max-h-[220px]">
        {echelle.graduations.map((v) => (
          <g key={v}>
            <line x1={gauche} x2={L - 4} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth={1} />
            <text x={gauche - 6} y={y(v) + 4} textAnchor="end" className="fill-muted text-[11px]">
              {euros(v)}
            </text>
          </g>
        ))}
        {barres.map((b, i) => {
          const cx = gauche + (i + 0.5) * pasX;
          const yCapital = y(b.capital);
          const yTotal = y(b.capital + b.interets);
          return (
            <g key={`${b.premierNumero}`} className={b.passee ? "opacity-30" : undefined}>
              <title>
                {`${libelleBarre(b, parAnnee)} : ${euros(b.capital)} € de capital, ${euros(b.interets)} € d'intérêts${b.passee ? " (payé)" : ""}`}
              </title>
              <rect x={cx - largeur / 2} y={yCapital} width={largeur} height={Math.max(0, y(0) - yCapital)} className="fill-accent" />
              <rect x={cx - largeur / 2} y={yTotal} width={largeur} height={Math.max(0, yCapital - yTotal)} className="fill-thread" />
              {i % pas === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-muted text-[10.5px]">
                  {libelleBarre(b, parAnnee)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="text-[0.78rem] text-muted">
        Avec des échéances constantes, les premières paient surtout des intérêts ; plus le capital restant baisse, plus
        l&apos;échéance rembourse de capital.
      </figcaption>
    </figure>
  );
}

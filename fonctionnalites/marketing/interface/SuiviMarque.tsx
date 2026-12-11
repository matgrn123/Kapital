import {
  effetAction,
  estimationJauge,
  historiqueMarque,
  tendance,
  type CoefficientsMarketing,
  type DepenseMarketing,
  type ReglesSuiviMarque,
  type Tendance,
} from "@kapital/engine";
import { Courbe, Jauge, Note } from "../../../noyau/interface/ui";

/** Une dépense marketing passée au grand livre, avec son mois de jeu. */
export type EcritureMarketing = { readonly mois: number; readonly depense: DepenseMarketing };

type Marque = { readonly notoriete: number; readonly desirabilite: number };
type CleJauge = "notoriete" | "desirabilite";

const TEXTE_TENDANCE: Record<Tendance, string> = {
  hausse: "▲ en hausse ce mois-ci",
  baisse: "▼ en baisse ce mois-ci",
  stable: "stable ce mois-ci",
};

function arrondi(x: number): string {
  return x.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

/**
 * Jauges de la marque telles que le joueur les connaît : une tranche (« entre 30 et 40 »), le
 * sens du mois, la courbe des 12 derniers mois (estimée) et les actions du mois qui l'ont fait
 * bouger. Les chiffres viennent du moteur (historiqueMarque, estimationJauge) : l'écran n'en décide aucun.
 */
export function SuiviMarque({
  marque,
  moisCourant,
  depenses,
  nbMois,
  coefficients,
  suivi,
  libelle,
}: {
  marque: Marque;
  moisCourant: number;
  depenses: readonly EcritureMarketing[];
  nbMois: number;
  coefficients: CoefficientsMarketing;
  suivi: ReglesSuiviMarque;
  libelle: (type: string) => string;
}) {
  const parMois = new Map<number, DepenseMarketing[]>();
  for (const d of depenses) parMois.set(d.mois, [...(parMois.get(d.mois) ?? []), d.depense]);
  const historique = historiqueMarque(marque, moisCourant, parMois, nbMois, coefficients);
  const moisPrecedent = historique.length >= 2 ? historique[historique.length - 2]! : null;
  const duMois = parMois.get(moisCourant) ?? [];

  const bloc = (cle: CleJauge, titre: string, ton: "accent" | "or") => {
    const est = estimationJauge(marque[cle], suivi);
    // La courbe montre aussi des tranches : le joueur ne voit jamais le chiffre exact.
    const courbe = historique.map((p) => estimationJauge(p[cle], suivi).milieu);
    const sens = moisPrecedent ? tendance(marque[cle], moisPrecedent[cle]) : null;
    // Causes du mois : effet moyen de chaque action passée ce mois-ci sur cette jauge.
    const causes = duMois
      .map((d) => {
        const e = effetAction(d, coefficients);
        return { action: d.action, effet: cle === "notoriete" ? e.deltaNotoriete : e.deltaDesirabilite };
      })
      .filter((c) => Math.abs(c.effet) >= 0.05);
    return (
      <div className="flex flex-col gap-2">
        <Jauge libelle={titre} valeur={est.milieu} max={100} ton={ton} texte={`entre ${est.min} et ${est.max}`} />
        {sens && <span className="text-[0.8rem] text-muted">{TEXTE_TENDANCE[sens]}</span>}
        {courbe.length >= 2 && (
          <div>
            <Courbe valeurs={courbe} titre={`${titre}, ${courbe.length} derniers mois (estimation)`} hauteur={40} />
            <span className="text-[0.75rem] text-muted">{courbe.length} derniers mois, estimés</span>
          </div>
        )}
        {causes.length > 0 ? (
          <ul className="text-[0.8rem] text-muted">
            {causes.map((c, i) => (
              <li key={`${c.action}-${i}`}>
                {libelle(c.action)} : {c.effet >= 0 ? "+" : "−"}
                {arrondi(Math.abs(c.effet))} en moyenne
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-[0.8rem] text-muted">Aucune action ce mois-ci : la jauge s&apos;use doucement.</span>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-4 sm:grid-cols-2">
        {bloc("notoriete", "Notoriété", "accent")}
        {bloc("desirabilite", "Désirabilité", "or")}
      </div>
      <Note>
        Sans étude de marché, tu ne connais tes jauges qu&apos;à {suivi.largeurTranche} points près. La courbe est
        recalculée à partir de tes actions passées : c&apos;est une estimation.
      </Note>
    </div>
  );
}

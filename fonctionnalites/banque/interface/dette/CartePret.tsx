import { profilRemboursementDette, type EcheanceSuivieDette, type EtatPretDette } from "@kapital/engine";
import type { ReactNode } from "react";
import { finDuMoisLisible, libelleMois, libelleMoisCourt } from "../../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { Carte, Jauge, Puce, Tableau } from "../../../../noyau/interface/ui";
import { ActionsPret } from "./actions/ActionsPret";
import { eurosArrondis, fenetreLignes, libelleObjet, pourcent } from "./affichage";
import { GraphiqueCapitalInterets } from "./GraphiqueCapitalInterets";

// Une carte par prêt : combien il reste, combien coûte la prochaine échéance, ce que le
// prêt aura coûté en intérêts, puis l'échéancier replié.

/** Au-delà, le graphique regroupe les échéances par année. */
const BARRES_PAR_ECHEANCE_MAX = 24;
/** Lignes de l'échéancier montrées avant « Tout voir ». */
const LIGNES_VISIBLES = 12;

export function CartePret({
  etat,
  maintenant,
  suretes = [],
}: {
  etat: EtatPretDette;
  maintenant: number;
  /** Sûretés données pour ce prêt (chantier D, branché à la fusion). */
  suretes?: readonly string[];
}) {
  const { pret, prochaine } = etat;
  const titre = libelleObjet(pret.objet);
  const statut =
    pret.statut === "defaut" ? (
      <Puce ton="critique">en défaut</Puce>
    ) : etat.nbEnRetard > 0 ? (
      <Puce ton="critique">
        {etat.nbEnRetard} échéance{etat.nbEnRetard > 1 ? "s" : ""} non payée{etat.nbEnRetard > 1 ? "s" : ""}
      </Puce>
    ) : (
      <Puce ton="bon">à jour</Puce>
    );

  return (
    <Carte surTitre={titre} titre={`${eurosArrondis(pret.capitalInitial)} empruntés`} action={statut}>
      <div className="flex flex-col gap-4">
        <p className="text-[0.84rem] text-muted">
          {pourcent(pret.tauxAnnuel, 2)} par an · {pret.dureeMois} mois
          {etat.moisFin !== null && <> · dernière échéance en {libelleMois(etat.moisFin)}</>}
        </p>

        <Jauge
          libelle="Capital remboursé"
          valeur={etat.capitalRembourse}
          max={pret.capitalInitial}
          ton="accent"
          texte={`${eurosArrondis(etat.capitalRembourse)} · ${Math.round(etat.progression * 100)} %`}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Bloc libelle="Capital restant dû" valeur={eurosArrondis(pret.capitalRestant)}>
            {etat.nbRestantes} échéance{etat.nbRestantes > 1 ? "s" : ""} restante{etat.nbRestantes > 1 ? "s" : ""} sur{" "}
            {etat.echeances.length}
          </Bloc>
          <Bloc
            libelle={prochaine?.etat === "en_retard" ? "Échéance non payée" : "Prochaine échéance"}
            valeur={prochaine ? `${formaterEuros(prochaine.mensualite)} €` : "—"}
            ton={prochaine?.etat === "en_retard" ? "critique" : undefined}
          >
            {prochaine ? (
              <>
                {prochaine.mois !== null ? finDuMoisLisible(prochaine.mois, maintenant) : `n° ${prochaine.numero}`}
                <br />
                {formaterEuros(prochaine.amortissement)} € de capital + {formaterEuros(prochaine.interets)} € d&apos;intérêts
              </>
            ) : (
              "Plus rien à payer"
            )}
          </Bloc>
          <Bloc libelle="Intérêts déjà payés" valeur={eurosArrondis(etat.interetsPayes)}>
            Une charge (compte 661) : ils ont réduit ton résultat.
          </Bloc>
          <Bloc libelle="Intérêts restant à payer" valeur={eurosArrondis(etat.interetsRestants)}>
            Coût total du prêt : {eurosArrondis(etat.coutTotalInterets)} d&apos;intérêts.
          </Bloc>
        </div>

        {suretes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[0.78rem] text-muted">Garanties données :</span>
            {suretes.map((s) => (
              <Puce key={s}>{s}</Puce>
            ))}
          </div>
        )}

        <ActionsPret pretId={pret.id} />

        {etat.echeances.length > 0 && <Echeancier etat={etat} titre={titre} />}
      </div>
    </Carte>
  );
}

function Bloc({
  libelle,
  valeur,
  ton,
  children,
}: {
  libelle: string;
  valeur: string;
  ton?: "critique";
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[10px] bg-surface-2 px-3 py-2.5">
      <span className="text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-muted">{libelle}</span>
      <span className={`text-[1.15rem] font-bold tabular-nums ${ton === "critique" ? "text-bad" : ""}`}>{valeur}</span>
      <span className="text-[0.78rem] text-muted">{children}</span>
    </div>
  );
}

const DETAILS = "rounded-[10px] border border-line [&_summary::-webkit-details-marker]:hidden";
const RESUME =
  "flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[0.88rem] font-semibold hover:text-accent";

function Echeancier({ etat, titre }: { etat: EtatPretDette; titre: string }) {
  const profil = profilRemboursementDette(etat.echeances, BARRES_PAR_ECHEANCE_MAX);
  const indexProchaine = etat.prochaine ? etat.echeances.indexOf(etat.prochaine) : -1;
  const { debut, fin } = fenetreLignes(etat.echeances.length, indexProchaine, LIGNES_VISIBLES);
  const visibles = etat.echeances.slice(debut, fin);
  const toutes = etat.echeances.length > LIGNES_VISIBLES;

  return (
    <details className={`group/echeancier ${DETAILS}`}>
      <summary className={RESUME}>
        <span>Voir l&apos;échéancier ({etat.echeances.length} échéances)</span>
        <span aria-hidden="true" className="inline-block text-muted group-open/echeancier:rotate-90 motion-safe:transition-transform">
          ›
        </span>
      </summary>
      <div className="flex flex-col gap-4 border-t border-line px-3 py-3">
        <GraphiqueCapitalInterets profil={profil} titre={`${titre} : capital et intérêts de chaque échéance`} />
        <TableauEcheances lignes={visibles} />
        {toutes && (
          <details className={`group/tout ${DETAILS}`}>
            <summary className={RESUME}>
              <span>Tout voir ({etat.echeances.length} lignes)</span>
              <span aria-hidden="true" className="inline-block text-muted group-open/tout:rotate-90 motion-safe:transition-transform">
                ›
              </span>
            </summary>
            <div className="max-h-[420px] overflow-y-auto border-t border-line px-1">
              <TableauEcheances lignes={etat.echeances} />
            </div>
          </details>
        )}
      </div>
    </details>
  );
}

const ETATS = {
  payee: { mot: "payée", classe: "text-muted" },
  en_retard: { mot: "non payée", classe: "font-semibold text-bad" },
  a_venir: { mot: "à venir", classe: "" },
} as const;

function TableauEcheances({ lignes }: { lignes: readonly EcheanceSuivieDette[] }) {
  return (
    <Tableau
      entetes={[
        { texte: "N°" },
        { texte: "Mois" },
        { texte: "Échéance", droite: true },
        { texte: "Capital", droite: true },
        { texte: "Intérêts", droite: true },
        { texte: "Reste dû après", droite: true },
        { texte: "État" },
      ]}
    >
      {lignes.map((e) => (
        <tr key={e.numero} className={e.etat === "payee" ? "text-muted" : undefined}>
          <td>{e.numero}</td>
          <td className="whitespace-nowrap">{e.mois !== null ? libelleMoisCourt(e.mois) : "—"}</td>
          <td className="text-right">{formaterEuros(e.mensualite)}</td>
          <td className="text-right">{formaterEuros(e.amortissement)}</td>
          <td className="text-right">{formaterEuros(e.interets)}</td>
          <td className="text-right">{formaterEuros(e.capitalRestantApres)}</td>
          <td className={`whitespace-nowrap ${ETATS[e.etat].classe}`}>{ETATS[e.etat].mot}</td>
        </tr>
      ))}
    </Tableau>
  );
}

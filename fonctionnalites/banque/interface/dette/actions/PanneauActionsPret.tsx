"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  evaluerReport,
  type NoteRisque,
  simulerRemboursementAnticipe,
  montantMinAnticipe,
  type ModeAnticipe,
  type Pret,
  type ReglesRemboursement,
  type StatutEntreprise,
} from "@kapital/engine";
import {
  Bouton,
  CLASSE_SAISIE,
  Champ,
  EcritureComptable,
  EncadreNotion,
  Ligne,
  Message,
  Options,
  Puce,
  Resultat,
} from "../../../../../noyau/interface/ui";
import { lignesAffichees, lireEuros } from "../../../../../apps/web/lib/apercu-lot4";
import { libelleMois } from "../../../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../../../apps/web/lib/formatage";
import { appelerAction } from "../../../../../noyau/interface/partage/reponses";

// Chantier B : les deux actions d'un prêt. Chaque option est chiffrée par le moteur
// (simulerRemboursementAnticipe, evaluerReport) avant d'être envoyée ; le serveur refait le
// même calcul et revérifie tout avant d'enregistrer.

const euros = (c: number) => `${formaterEuros(c)} €`;

type Volet = "anticipe" | "report" | null;

export function PanneauActionsPret({
  pret,
  tresorerie,
  statutEntreprise,
  mois,
  regles,
  note,
}: {
  pret: Pret;
  tresorerie: number;
  statutEntreprise: StatutEntreprise;
  mois: number;
  regles: ReglesRemboursement;
  /** Note de risque (chantier C) : entre dans l'accord du report. */
  note?: NoteRisque;
}) {
  const [volet, setVolet] = useState<Volet>(null);
  const basculer = (v: Exclude<Volet, null>) => setVolet((actuel) => (actuel === v ? null : v));
  const id = `actions-pret-${pret.id}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Bouton petit aria-expanded={volet === "anticipe"} aria-controls={id} onClick={() => basculer("anticipe")}>
          Rembourser par anticipation
        </Bouton>
        <Bouton petit aria-expanded={volet === "report"} aria-controls={id} onClick={() => basculer("report")}>
          Demander un report
        </Bouton>
      </div>
      <div id={id}>
        {volet === "anticipe" && (
          <VoletAnticipe pret={pret} tresorerie={tresorerie} mois={mois} regles={regles} onFermer={() => setVolet(null)} />
        )}
        {volet === "report" && (
          <VoletReport pret={pret} statutEntreprise={statutEntreprise} mois={mois} regles={regles} note={note} onFermer={() => setVolet(null)} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- Remboursement anticipé */

export function VoletAnticipe({
  pret,
  tresorerie,
  mois,
  regles,
  onFermer,
}: {
  pret: Pret;
  tresorerie: number;
  mois: number;
  regles: ReglesRemboursement;
  onFermer: () => void;
}) {
  const router = useRouter();
  const [quoi, setQuoi] = useState<"tout" | "partie">("tout");
  const [saisie, setSaisie] = useState("");
  const [mode, setMode] = useState<ModeAnticipe>("duree");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);

  const minimum = montantMinAnticipe(pret, regles);
  const montant = quoi === "partie" ? lireEuros(saisie) : null;
  const sim = useMemo(
    () =>
      quoi === "tout"
        ? simulerRemboursementAnticipe(pret, { total: true }, { mois, tresorerie }, regles)
        : montant === null
          ? null
          : simulerRemboursementAnticipe(pret, { montant, mode }, { mois, tresorerie }, regles),
    [pret, quoi, montant, mode, mois, tresorerie, regles],
  );

  async function confirmer() {
    if (!sim || !sim.ok) return;
    setErreur(null);
    setEnCours(true);
    const r = await appelerAction("/api/actions/rembourser-pret", {
      pretId: pret.id,
      total: sim.total,
      montantCentimes: sim.montant,
      mode,
      indemniteAttendue: sim.indemnite,
    });
    setEnCours(false);
    if (!r.ok) {
      setErreur(r.message);
      return;
    }
    setSucces(
      sim.total
        ? `Prêt soldé : ${euros(sim.sortieTresorerie)} prélevés. Tu ne paieras plus d'intérêts sur ce prêt.`
        : `Remboursement enregistré : ${euros(sim.montant)} de capital en moins.`,
    );
    router.refresh();
  }

  if (succes) {
    return (
      <div className="flex flex-col gap-2">
        <Message ton="succes">{succes}</Message>
        <Bouton petit onClick={onFermer}>Fermer</Bouton>
      </div>
    );
  }

  return (
    <section aria-label="Rembourser par anticipation" className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2 p-3.5">
      <h4 className="font-bold">Rembourser par anticipation</h4>
      <Options
        libelle="Combien rembourser ?"
        valeur={quoi}
        onChange={setQuoi}
        options={[
          { id: "tout", titre: "Tout solder", detail: `${euros(pret.capitalRestant)} de capital restant`, prix: undefined },
          { id: "partie", titre: "Une partie", detail: `Au moins ${euros(minimum)} (${Math.round(regles.anticipe.partMinCapitalInitial * 100)} % du capital emprunté)` },
        ]}
      />
      {quoi === "partie" && (
        <>
          <Champ libelle="Montant à rembourser" aide={`Entre ${euros(minimum)} et ${euros(pret.capitalRestant)}.`}>
            <input
              className={CLASSE_SAISIE}
              inputMode="decimal"
              placeholder="ex. 2 000"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              aria-invalid={saisie !== "" && montant === null}
            />
          </Champ>
          <Options
            libelle="Ensuite ?"
            valeur={mode}
            onChange={setMode}
            options={[
              { id: "duree", titre: "Finir plus tôt", detail: "Même mensualité, moins d'échéances : c'est ce qui économise le plus d'intérêts." },
              { id: "mensualite", titre: "Payer moins chaque mois", detail: "Même durée, mensualité plus basse : soulage ta trésorerie." },
            ]}
          />
        </>
      )}

      {quoi === "partie" && saisie !== "" && montant === null && (
        <Message ton="erreur">Montant illisible : écris un nombre en euros, par exemple 2 000 ou 2 000,50.</Message>
      )}
      {sim && !sim.ok && (
        <Message ton="erreur">
          {sim.message}
          {sim.conseil && <span className="mt-1 block font-normal">{sim.conseil}</span>}
        </Message>
      )}
      {sim && sim.ok && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Resultat libelle="Économie d'intérêts" valeur={euros(sim.economieInterets)} detail="intérêts que tu ne paieras plus" />
            <Resultat libelle="Indemnité" valeur={`− ${euros(sim.indemnite)}`} detail={`${Math.round(regles.anticipe.indemniteTaux * 100)} % du capital remboursé, au plus ${regles.anticipe.indemnitePlafondMoisInterets} mois d'intérêts`} />
            <div className="flex flex-col gap-1">
              <Resultat libelle="Gain net" valeur={euros(sim.gainNet)} />
              <span>
                {sim.gainNet > 0 ? (
                  <Puce ton="bon">● Rentable</Puce>
                ) : sim.gainNet === 0 ? (
                  <Puce ton="alerte">● Neutre</Puce>
                ) : (
                  <Puce ton="critique">● Tu perds de l&apos;argent</Puce>
                )}
              </span>
            </div>
          </div>
          <div>
            <Ligne libelle="Sortie de trésorerie">{euros(sim.sortieTresorerie)}</Ligne>
            <Ligne libelle="Trésorerie après">{euros(tresorerie - sim.sortieTresorerie)}</Ligne>
            <Ligne libelle="Mensualité">
              {euros(sim.mensualiteAvant)} → {sim.total ? "plus rien" : euros(sim.mensualiteApres)}
            </Ligne>
            <Ligne libelle="Échéances restantes">
              {sim.echeancesRestantesAvant} → {sim.echeancesRestantesApres}
            </Ligne>
            <Ligne libelle="Dernière échéance">
              {sim.finAvant !== null ? libelleMois(sim.finAvant) : "—"} → {sim.finApres !== null ? libelleMois(sim.finApres) : "aujourd'hui"}
            </Ligne>
          </div>
          <EcritureComptable libelle={sim.ecriture.libelle} etiquette="aperçu" lignes={lignesAffichees(sim.ecriture)} />
          <EncadreNotion titre="Indemnité de remboursement anticipé">
            La banque comptait sur tes intérêts : si tu rembourses plus tôt, le contrat prévoit une indemnité. Rembourser
            vaut le coup quand les intérêts économisés dépassent cette indemnité.
          </EncadreNotion>
          {erreur && <Message ton="erreur">{erreur}</Message>}
          <div className="flex flex-wrap gap-2">
            <Bouton variante="principal" onClick={confirmer} disabled={enCours}>
              {enCours ? "Enregistrement…" : sim.total ? "Confirmer : solder le prêt" : "Confirmer le remboursement"}
            </Bouton>
            <Bouton variante="discret" onClick={onFermer}>Annuler</Bouton>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- Report */

export function VoletReport({
  pret,
  statutEntreprise,
  mois,
  regles,
  note,
  onFermer,
}: {
  pret: Pret;
  statutEntreprise: StatutEntreprise;
  mois: number;
  regles: ReglesRemboursement;
  note?: NoteRisque;
  onFermer: () => void;
}) {
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const d = useMemo(() => evaluerReport(pret, { mois, statutEntreprise, ...(note ? { note } : {}) }, regles), [pret, mois, statutEntreprise, regles, note]);

  async function confirmer() {
    if (!d.ok) return;
    setErreur(null);
    setEnCours(true);
    const r = await appelerAction("/api/actions/reporter-echeance", { pretId: pret.id });
    setEnCours(false);
    if (!r.ok) {
      setErreur(r.message);
      return;
    }
    setSucces(`Report accordé : rien ne sera prélevé à la fin de ${libelleMois(mois)} sur ce prêt.`);
    router.refresh();
  }

  if (succes) {
    return (
      <div className="flex flex-col gap-2">
        <Message ton="succes">{succes}</Message>
        <Bouton petit onClick={onFermer}>Fermer</Bouton>
      </div>
    );
  }

  return (
    <section aria-label="Demander un report" className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2 p-3.5">
      <h4 className="font-bold">Demander un report de l&apos;échéance</h4>
      {!d.ok ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Puce ton="critique">● Refusé</Puce>
            <span className="text-[0.88rem]">La banque répond :</span>
          </div>
          <Message ton="erreur">
            {d.message}
            {d.conseil && <span className="mt-1 block font-normal">Ce qu&apos;il faudrait changer : {d.conseil}</span>}
          </Message>
          <Bouton petit variante="discret" onClick={onFermer}>Fermer</Bouton>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Puce ton="bon">● Accordé</Puce>
            <span className="text-[0.88rem]">
              La banque accepte de décaler l&apos;échéance n°{d.numeroReporte} ({euros(d.montantReporte)}) d&apos;un mois.
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Resultat libelle="Coût du report" valeur={euros(d.coutTotal)} detail={`${euros(d.frais)} de frais + ${euros(d.surcoutInterets)} d'intérêts en plus`} />
            <Resultat libelle="Trésorerie gardée ce mois" valeur={euros(d.montantReporte - d.frais)} detail="l'échéance qui ne sera pas prélevée, moins les frais" />
          </div>
          <div>
            <Ligne libelle="Intérêts du mois ajoutés au capital">{euros(d.interetsCapitalises)}</Ligne>
            <Ligne libelle="Mensualité">
              {euros(d.mensualiteAvant)} → {euros(d.mensualiteApres)}
            </Ligne>
            <Ligne libelle="Dernière échéance">
              {libelleMois(d.finAvant)} → {libelleMois(d.finApres)}
            </Ligne>
            <Ligne libelle="Reports encore possibles sur ce prêt">{d.reportsRestants}</Ligne>
          </div>
          {d.ecriture.lignes.length > 0 && (
            <EcritureComptable libelle={d.ecriture.libelle} etiquette="aperçu" lignes={lignesAffichees(d.ecriture)} />
          )}
          <EncadreNotion titre="Intérêts intercalaires">
            Reporter une échéance ne l&apos;efface pas : les intérêts du mois s&apos;ajoutent à ta dette et produisent
            eux-mêmes des intérêts. Un report dépanne, il ne remplace pas une trésorerie saine.
          </EncadreNotion>
          {erreur && <Message ton="erreur">{erreur}</Message>}
          <div className="flex flex-wrap gap-2">
            <Bouton variante="principal" onClick={confirmer} disabled={enCours}>
              {enCours ? "Enregistrement…" : "Confirmer le report"}
            </Bouton>
            <Bouton variante="discret" onClick={onFermer}>Annuler</Bouton>
          </div>
        </>
      )}
    </section>
  );
}

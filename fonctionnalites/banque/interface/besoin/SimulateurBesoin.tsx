"use client";

import { useMemo, useState } from "react";
import {
  analyserBesoin,
  type AnalyseBesoin,
  type ConseilFinancement,
  type DonneesBesoin,
  type ProjetBesoin,
  type ReglesBesoin,
  type ReglesPret,
} from "@kapital/engine";
import { BoutonLien, Carte, EncadreNotion, Puce, SurTitre } from "../../../../noyau/interface/ui";
import { libelleMois } from "../../../../apps/web/lib/cadre";
import { eurosRonds, LIBELLE_OBJET } from "../suretes/format";
import { GraphiquePlan } from "./GraphiquePlan";
import { ProjetsBesoin } from "./ProjetsBesoin";

// Chantier D : « Mon besoin ». Le serveur fournit la situation (sans projet) ; le joueur ajoute
// ses projets et le moteur (analyserBesoin, fonction pure) recalcule tout dans le navigateur.

export function SimulateurBesoin({
  donnees,
  regles,
  reglesPret,
}: {
  donnees: DonneesBesoin;
  regles: ReglesBesoin;
  reglesPret: ReglesPret;
}) {
  const [projets, setProjets] = useState<readonly ProjetBesoin[]>([]);
  const [compteur, setCompteur] = useState(0);
  const a = useMemo(() => analyserBesoin({ ...donnees, projets }, regles, reglesPret), [donnees, projets, regles, reglesPret]);

  return (
    <div className="flex flex-col gap-4">
      <Hero a={a} moisCourant={donnees.moisCourant} />

      <div className="grid gap-4 lg:grid-cols-3">
        <CarteAlerte a={a} moisCourant={donnees.moisCourant} horizon={regles.horizonAlerteMois} />
        <CarteBfr a={a} seuil={regles.bfrMoisVentesSurveiller} />
        <CarteRythme a={a} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <Carte
          surTitre={`Plan de financement · ${regles.horizonPlanMois} mois`}
          titre="Ta trésorerie, mois par mois"
        >
          <GraphiquePlan lignes={a.plan.lignes} coussin={a.coussin} />
          <EmploisRessources a={a} />
        </Carte>
        <Carte surTitre="Simulation" titre="Un projet à financer ?">
          <p className="mb-3 text-[0.86rem] text-muted">
            Ajoute ce que tu veux acheter : le plan, le besoin et les conseils se recalculent aussitôt. Rien
            n&apos;est acheté ni enregistré.
          </p>
          <ProjetsBesoin
            projets={projets}
            moisCourant={donnees.moisCourant}
            horizon={regles.horizonPlanMois}
            onAjouter={(p) => {
              setProjets((x) => [...x, { ...p, id: `projet-${compteur}` }]);
              setCompteur((n) => n + 1);
            }}
            onRetirer={(id) => setProjets((x) => x.filter((p) => p.id !== id))}
          />
        </Carte>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="conseils-titre">
        <div>
          <SurTitre>Conseil</SurTitre>
          <h3 id="conseils-titre" className="text-base font-bold">
            Le bon outil pour chaque besoin
          </h3>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {a.conseils.map((c) => (
            <CarteConseil key={c.id} c={c} />
          ))}
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <EncadreNotion titre="Le besoin en fonds de roulement (BFR)">
          Entre le moment où tu paies le tissu et celui où ton client te paie, ton argent est bloqué dans le
          stock et les factures. Ce trou, c&apos;est le BFR : il grossit avec tes ventes, et il se finance avec un
          prêt court, jamais avec un prêt de quinze ans.
        </EncadreNotion>
        <EncadreNotion titre="Financer le long terme avec du long terme">
          Un local sert quinze ans, une machine cinq : rembourse-les à ce rythme. Si tu les paies avec ta
          trésorerie, c&apos;est ton quotidien (salaires, tissu) qui manquera d&apos;argent.
        </EncadreNotion>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Grand chiffre */

function Hero({ a, moisCourant }: { a: AnalyseBesoin; moisCourant: number }) {
  const d = a.decomposition;
  const besoin = a.besoin > 0;
  return (
    <Carte className="border-accent/40">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-center">
        <div className="flex flex-col gap-1.5">
          <SurTitre>De combien as-tu besoin ?</SurTitre>
          <span
            className={`font-display text-[2.6rem] font-extrabold leading-none tabular-nums max-[520px]:text-[2.1rem] ${
              besoin ? "text-ink" : "text-good"
            }`}
          >
            {eurosRonds(a.besoin)}
          </span>
          <span>
            {besoin ? (
              <Puce ton={a.alerte.niveau === "danger" ? "critique" : "alerte"}>à financer</Puce>
            ) : (
              <Puce ton="bon">rien à emprunter : sain</Puce>
            )}
          </span>
          <p className="text-[0.88rem] text-muted">
            {besoin
              ? `C'est ce qu'il te manque pour que ta trésorerie ne descende jamais sous ton coussin de sécurité (${eurosRonds(a.coussin)}) d'ici ${libelleMois(moisCourant + a.plan.lignes.length - 1)}. Le moment le plus serré : ${libelleMois(a.plan.pointBas.mois)}.`
              : `Ta trésorerie reste au-dessus de ton coussin de sécurité (${eurosRonds(a.coussin)}) pendant les ${a.plan.lignes.length} prochains mois.`}
          </p>
        </div>
        <div className="flex flex-col gap-0.5 rounded-xl bg-surface-2 p-3.5 text-[0.88rem]">
          <SurTitre className="mb-1">D&apos;où vient ce chiffre (au point le plus bas, {libelleMois(a.plan.pointBas.mois)})</SurTitre>
          <LigneCalcul libelle="Trésorerie aujourd'hui" montant={d.tresorerieActuelle} />
          <LigneCalcul
            libelle={d.fluxActivite >= 0 ? "+ ce que ton activité rapporte" : "− ce que ton activité coûte"}
            montant={Math.abs(d.fluxActivite)}
            ton={d.fluxActivite < 0 ? "critique" : undefined}
          />
          <LigneCalcul libelle="− échéances de tes prêts" montant={d.remboursements} />
          <LigneCalcul libelle="− tes projets" montant={d.investissements} />
          <LigneCalcul libelle="= trésorerie au plus bas" montant={d.tresoreriePointBas} fort ton={d.tresoreriePointBas < 0 ? "critique" : undefined} />
          <LigneCalcul libelle="Coussin de sécurité voulu" montant={d.coussin} />
          <LigneCalcul libelle="Besoin = coussin − trésorerie au plus bas" montant={d.besoin} fort />
        </div>
      </div>
    </Carte>
  );
}

function LigneCalcul({ libelle, montant, fort = false, ton }: { libelle: string; montant: number; fort?: boolean; ton?: "critique" }) {
  return (
    <div className={`flex justify-between gap-3 py-0.5 ${fort ? "border-t border-line pt-1.5 font-bold" : ""}`}>
      <span>{libelle}</span>
      <span className={`tabular-nums ${ton === "critique" ? "text-bad" : ""}`}>{eurosRonds(montant)}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ Trois cartes de santé */

const ALERTE = {
  sain: { mot: "sain", ton: "bon" },
  surveiller: { mot: "à surveiller", ton: "alerte" },
  danger: { mot: "dangereux", ton: "critique" },
} as const;

function CarteAlerte({ a, moisCourant, horizon }: { a: AnalyseBesoin; moisCourant: number; horizon: number }) {
  const al = a.alerte;
  const s = ALERTE[al.niveau];
  return (
    <Carte surTitre={`Alerte de trésorerie · ${horizon} mois`} titre="Si tu ne changes rien">
      <div className="flex flex-col gap-2">
        <span>
          <Puce ton={s.ton}>{s.mot}</Puce>
        </span>
        <p className="text-[0.88rem]">
          {al.niveau === "danger" && al.premierMoisDecouvert !== null
            ? `Ton compte passerait à découvert en ${libelleMois(al.premierMoisDecouvert)} (au plus bas ${eurosRonds(al.tresorerieMin)}). Agis maintenant : un découvert coûte des agios et fait baisser ta note.`
            : al.niveau === "surveiller"
              ? `Ta trésorerie passerait sous ton coussin de sécurité, au plus bas ${eurosRonds(al.tresorerieMin)} en ${libelleMois(al.moisMin)}. Pas de découvert, mais peu de marge.`
              : `Ta trésorerie reste au-dessus de ton coussin jusqu'en ${libelleMois(moisCourant + horizon - 1)}.`}
        </p>
        <p className="text-[0.76rem] text-muted">
          {al.fiabilite === "aucune"
            ? "Aucun mois clos pour l'instant : la prévision ne compte que tes échéances de prêt."
            : al.fiabilite === "partielle"
              ? `Prévision sur ${a.rythme.moisObserves} mois d'historique seulement : à prendre avec prudence.`
              : `Prévision au rythme moyen de tes ${a.rythme.moisObserves} derniers mois, échéances de prêt comprises.`}
        </p>
      </div>
    </Carte>
  );
}

function CarteBfr({ a, seuil }: { a: AnalyseBesoin; seuil: number }) {
  const b = a.bfr;
  return (
    <Carte surTitre="Besoin en fonds de roulement" titre={eurosRonds(b.montant)}>
      <div className="flex flex-col gap-1 text-[0.86rem]">
        <Puce ton={b.niveau === "sain" ? "bon" : "alerte"}>
          {b.enMoisDeVentes === null
            ? "pas encore de ventes"
            : `${b.enMoisDeVentes.toLocaleString("fr-FR")} mois de ventes · ${b.niveau === "sain" ? "sain" : "à surveiller"}`}
        </Puce>
        <div className="mt-1.5 flex flex-col">
          <LigneCalcul libelle="Stocks" montant={b.stocks} />
          <LigneCalcul libelle="+ ce que tes clients te doivent" montant={b.creances} />
          <LigneCalcul libelle="− ce que tu dois aux fournisseurs" montant={b.dettesFournisseurs} />
        </div>
        <p className="text-[0.76rem] text-muted">
          L&apos;argent bloqué dans ton cycle de vente. Au-delà de {seuil} mois de ventes, il pèse sur ta trésorerie.
        </p>
      </div>
    </Carte>
  );
}

function CarteRythme({ a }: { a: AnalyseBesoin }) {
  const r = a.rythme;
  return (
    <Carte surTitre="Ton rythme mensuel" titre={`${r.flux >= 0 ? "+" : "−"}${eurosRonds(Math.abs(r.flux))} par mois`}>
      <div className="flex flex-col gap-1 text-[0.86rem]">
        <Puce ton={r.flux > 0 ? "bon" : r.flux === 0 ? "neutre" : "critique"}>
          {r.flux > 0 ? "ton activité rapporte : sain" : r.flux === 0 ? "pas encore mesuré" : "ton activité coûte : dangereux"}
        </Puce>
        <div className="mt-1.5 flex flex-col">
          <LigneCalcul libelle="Encaissements" montant={r.encaissements} />
          <LigneCalcul libelle="− décaissements courants" montant={r.decaissements} />
        </div>
        <p className="text-[0.76rem] text-muted">
          Moyenne de tes derniers mois clos, hors emprunts, apports et achats de matériel ou de locaux.
        </p>
      </div>
    </Carte>
  );
}

/* ------------------------------------------------------------------ Emplois et ressources */

function EmploisRessources({ a }: { a: AnalyseBesoin }) {
  const p = a.plan;
  return (
    <details className="mt-3 text-[0.86rem]">
      <summary className="cursor-pointer select-none font-semibold text-accent">Voir le détail (emplois et ressources)</summary>
      <div className="mt-2 grid gap-4 sm:grid-cols-2">
        <div>
          <SurTitre>Ressources (ce qui rentre)</SurTitre>
          <LigneCalcul libelle="Autofinancement (activité − intérêts)" montant={p.ressources.autofinancement} ton={p.ressources.autofinancement < 0 ? "critique" : undefined} />
        </div>
        <div>
          <SurTitre>Emplois (ce qui sort)</SurTitre>
          <LigneCalcul libelle="Projets" montant={p.emplois.investissements} />
          <LigneCalcul libelle="Remboursement du capital des prêts" montant={p.emplois.remboursementsCapital} />
          <LigneCalcul libelle="Total" montant={p.emplois.total} fort />
        </div>
      </div>
      <p className="mt-2">
        Variation de trésorerie sur la période :{" "}
        <b className={p.variationTresorerie < 0 ? "text-bad" : "text-good"}>
          {p.variationTresorerie >= 0 ? "+" : "−"}
          {eurosRonds(Math.abs(p.variationTresorerie))}
        </b>
      </p>
    </details>
  );
}

/* ------------------------------------------------------------------ Conseils */

function CarteConseil({ c }: { c: ConseilFinancement }) {
  const pret = c.lien !== undefined && c.montant !== undefined && c.dureeMois !== undefined;
  return (
    <Carte
      surTitre={pret ? `Prêt ${LIBELLE_OBJET[c.outil]?.toLowerCase() ?? ""}` : c.outil === "activite" ? "Avant tout" : "Bonne nouvelle"}
      titre={c.titre}
      className={c.outil === "activite" ? "border-bad/40" : undefined}
    >
      <div className="flex flex-col gap-3">
        <p className="text-[0.88rem]">{c.phrase}</p>
        {pret && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-[0.84rem] text-muted">
              <b className="text-ink tabular-nums">{eurosRonds(c.montant!)}</b> sur {c.dureeMois} mois
              {c.depassePlafond && <> · <Puce ton="alerte">plafond atteint</Puce></>}
            </p>
            <BoutonLien href={c.lien!} variante="principal">
              Voir les offres pour ce prêt
            </BoutonLien>
          </div>
        )}
        {c.outil === "activite" && (
          <div>
            <BoutonLien href="/indicateurs" variante="secondaire">
              Voir mon point mort
            </BoutonLien>
          </div>
        )}
      </div>
    </Carte>
  );
}

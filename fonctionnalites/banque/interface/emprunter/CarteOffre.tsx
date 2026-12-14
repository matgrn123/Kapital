"use client";

import { useState } from "react";
import type { LevierNegociation, LevierPossible, OffreDetaillee, Preteur, RefusOffre } from "@kapital/engine";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { Bouton, Ligne, Message, Puce } from "../../../../noyau/interface/ui";
import { SuretesOffre } from "../suretes/SuretesOffre";
import { delaiTexte, heureTexte, points, pourcent, resteTexte } from "./format";

// Banque, chantier C : une offre de prêteur, en carte. Tous les chiffres viennent du moteur.

export type NegociationAffichee = { readonly reussi: boolean; readonly levier: LevierNegociation; readonly message: string };

const euros = (c: number) => `${formaterEuros(c)} €`;

function LigneTaux({ libelle, valeur, signe }: { libelle: string; valeur: number; signe: "+" | "−" }) {
  if (valeur === 0) return null;
  return (
    <div className="flex justify-between gap-2">
      <span>{libelle}</span>
      <span className="tabular-nums">
        {signe} {points(valeur)}
      </span>
    </div>
  );
}

export function CarteOffre({
  offre,
  preteur,
  meilleure,
  plusRapide,
  deposee,
  possibleA,
  maintenant,
  negociation,
  leviers,
  chances,
  choisies,
  surChoix,
  surNegocier,
  negociationEnCours,
  surSigner,
  selectionnee,
  verrouille,
}: {
  offre: OffreDetaillee;
  preteur: Preteur;
  meilleure: boolean;
  plusRapide: boolean;
  /** La demande est déposée : on peut négocier et signer (sinon, ce sont des estimations). */
  deposee: boolean;
  /** Instant où la signature devient possible (null si pas de demande déposée). */
  possibleA: number | null;
  maintenant: number;
  negociation: NegociationAffichee | null;
  leviers: readonly LevierPossible[];
  chances: Readonly<Record<LevierNegociation, number>>;
  choisies: readonly string[];
  surChoix: (type: string, accepte: boolean) => void;
  surNegocier: (levier: LevierNegociation) => void;
  negociationEnCours: boolean;
  surSigner: () => void;
  selectionnee: boolean;
  verrouille: boolean;
}) {
  const [ouvrirNego, setOuvrirNego] = useState(false);
  const d = offre.detailTaux;
  const attente = possibleA !== null && possibleA > maintenant;
  const inFine = offre.mode === "in_fine";

  return (
    <article
      className={`flex min-w-0 flex-col gap-3 rounded-[14px] border bg-surface p-[18px] ${
        selectionnee ? "border-accent ring-2 ring-accent/30" : meilleure ? "border-good" : "border-line"
      }`}
      aria-label={`Offre de ${preteur.nom}`}
    >
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Puce ton={preteur.profil === "fonds" ? "alerte" : "accent"}>{preteur.libelle_profil ?? (preteur.profil === "fonds" ? "Fonds" : "Banque")}</Puce>
          {meilleure && <Puce ton="bon">★ Moins chère au total</Puce>}
          {plusRapide && <Puce ton="accent">⚡ Plus rapide</Puce>}
          {offre.relation.niveau !== "nouveau" && (
            <Puce ton={offre.relation.niveau === "degradee" ? "critique" : "bon"}>{offre.relation.libelle}</Puce>
          )}
        </div>
        <h3 className="text-base font-bold">{preteur.nom}</h3>
      </header>

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col">
          <span className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted">Taux</span>
          <span className="font-display text-[1.6rem] font-extrabold leading-[1.1] tabular-nums">{pourcent(offre.tauxAnnuel)}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted">{inFine ? "Intérêts / mois" : "Mensualité"}</span>
          <span className="font-display text-[1.6rem] font-extrabold leading-[1.1] tabular-nums">{euros(offre.mensualite)}</span>
        </div>
      </div>
      {inFine && (
        <p className="text-[0.8rem] text-muted">
          Puis <b className="text-ink">{euros(offre.derniereEcheance)}</b> à la dernière échéance (tout le capital).
        </p>
      )}

      <div>
        <Ligne libelle="Coût total du crédit" fort>
          {euros(offre.coutTotalCredit)}
        </Ligne>
        <Ligne libelle="TEG (frais compris)">{pourcent(offre.teg)}</Ligne>
        <Ligne libelle="Frais de dossier">{euros(offre.fraisDossier)}</Ligne>
        {offre.coutSuretes > 0 && <Ligne libelle="Coût des garanties">{euros(offre.coutSuretes)}</Ligne>}
        <Ligne libelle="Reçu sur ton compte">{euros(offre.montantRecu)}</Ligne>
        {offre.apportExige > 0 && <Ligne libelle="Ton apport exigé">{euros(offre.apportExige)}</Ligne>}
        {offre.couvertureEcheances !== null && (
          <Ligne libelle="Tes bénéfices couvrent tes échéances">{`${offre.couvertureEcheances.toLocaleString("fr-FR")} fois`}</Ligne>
        )}
        <Ligne libelle="Délai de réponse">{delaiTexte(offre.delaiReponseHeures)}</Ligne>
      </div>

      <details className="text-[0.8rem]">
        <summary className="cursor-pointer font-semibold text-accent">Comment ce taux est calculé</summary>
        <div className="mt-1.5 flex flex-col gap-0.5 text-muted">
          <LigneTaux libelle="€STR (taux de la BCE entre banques)" valeur={d.estr} signe="+" />
          <LigneTaux libelle="Marge pour cet objet" valeur={d.margeObjet} signe="+" />
          <LigneTaux libelle="Prime de risque de ta note (garanties imposées comprises)" valeur={d.primeNote} signe="+" />
          <LigneTaux
            libelle={d.ajustementPreteur >= 0 ? "Supplément du prêteur" : "Remise du prêteur"}
            valeur={Math.abs(d.ajustementPreteur)}
            signe={d.ajustementPreteur >= 0 ? "+" : "−"}
          />
          <LigneTaux libelle="Majoration in fine" valeur={d.majorationInFine} signe="+" />
          <LigneTaux libelle="Remise sur son objet préféré" valeur={d.remiseObjetPrefere} signe="−" />
          <LigneTaux
            libelle={d.effetRelation < 0 ? "Bonus de fidélité" : "Malus d'incidents"}
            valeur={Math.abs(d.effetRelation)}
            signe={d.effetRelation < 0 ? "−" : "+"}
          />
          <LigneTaux libelle="Garanties acceptées" valeur={d.baisseSuretes} signe="−" />
          <LigneTaux libelle="Négociation" valeur={d.baisseNegociation} signe="−" />
          {d.plancherAtteint && (
            <p className="mt-1 text-thread">Plancher du prêteur atteint : il ne descend pas sous {pourcent(d.plancher)}.</p>
          )}
        </div>
      </details>

      <SuretesOffre suretes={offre.suretes} covenants={offre.covenants} choisies={choisies} surChoix={surChoix} />

      {negociation ? (
        <Message ton={negociation.reussi ? "succes" : "info"}>
          {negociation.reussi ? "Négociation réussie : " : "Négociation tentée : "}
          {negociation.message}
        </Message>
      ) : deposee && !verrouille ? (
        ouvrirNego ? (
          <div className="flex flex-col gap-2 rounded-[10px] border border-line bg-surface-2 p-2.5">
            <p className="text-[0.8rem] font-semibold">Une seule tentative. Sur quoi négocier ?</p>
            {leviers.map((l) => (
              <Bouton
                key={l.levier}
                petit
                disabled={!l.possible || negociationEnCours}
                onClick={() => surNegocier(l.levier)}
                className="justify-between text-left"
              >
                <span>
                  {l.levier === "taux" ? "Le taux" : "Les garanties"}
                  <span className="block text-[0.74rem] font-normal text-muted">{l.effet}</span>
                </span>
                {l.possible && <span className="tabular-nums">{Math.round(chances[l.levier] * 100)} % de chances</span>}
              </Bouton>
            ))}
            <Bouton petit variante="discret" onClick={() => setOuvrirNego(false)}>
              Annuler
            </Bouton>
          </div>
        ) : (
          <Bouton petit onClick={() => setOuvrirNego(true)} disabled={negociationEnCours}>
            Négocier
          </Bouton>
        )
      ) : null}

      <div className="mt-auto flex flex-col gap-1.5">
        {deposee && attente && possibleA !== null && (
          <p className="text-[0.8rem] text-thread">
            ⏳ Dossier à l&apos;étude : signature possible {heureTexte(possibleA)} ({resteTexte(possibleA - maintenant)}).
          </p>
        )}
        <Bouton
          variante={meilleure ? "principal" : "secondaire"}
          disabled={!deposee || attente || verrouille}
          onClick={surSigner}
        >
          {selectionnee ? "Offre choisie ↓" : "Choisir cette offre"}
        </Bouton>
      </div>
    </article>
  );
}

export function CarteRefus({ refus, preteur, surAppliquer }: { refus: RefusOffre; preteur: Preteur; surAppliquer?: () => void }) {
  return (
    <article className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-dashed border-line bg-surface p-[14px]" aria-label={`Refus de ${preteur.nom}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Puce ton="critique">Refus</Puce>
        <b className="text-[0.92rem]">{preteur.nom}</b>
      </div>
      <p className="text-[0.84rem]">{refus.message}</p>
      <p className="text-[0.8rem] text-muted">→ {refus.conseil}</p>
      {surAppliquer && (
        <Bouton petit onClick={surAppliquer}>
          {refus.montantMaximal !== undefined
            ? `Demander ${euros(refus.montantMaximal)}`
            : refus.dureeMaxMois !== undefined
              ? `Passer à ${refus.dureeMaxMois} mois`
              : "Passer en amortissable"}
        </Bouton>
      )}
    </article>
  );
}

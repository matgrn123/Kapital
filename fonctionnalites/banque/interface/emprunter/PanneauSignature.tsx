"use client";

import { ecrituresSignature, type OffreDetaillee } from "@kapital/engine";
import { extraitEcheancier, lignesAffichees } from "../../../../apps/web/lib/apercu-lot4";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { Bouton, Carte, EcritureComptable, EncadreNotion, Faits, Note, Tableau } from "../../../../noyau/interface/ui";
import { dureeTexte, pourcent } from "./format";

// Banque, chantier C : récapitulatif avant signature, avec les écritures comptables (aperçu,
// calculées par le moteur comme le fera la fonction SQL signer_offre_pret).

const euros = (c: number) => `${formaterEuros(c)} €`;

export function PanneauSignature({
  offre,
  tresorerie,
  moisCourant,
  enCours,
  surConfirmer,
  surAnnuler,
}: {
  offre: OffreDetaillee;
  tresorerie: number;
  moisCourant: number;
  enCours: boolean;
  surConfirmer: () => void;
  surAnnuler: () => void;
}) {
  const ecritures = ecrituresSignature(offre, { idPret: "apercu", mois: moisCourant });
  const lignes = extraitEcheancier(offre.echeancier);
  return (
    <Carte surTitre="Dernière étape" titre={`Signer avec ${offre.preteurNom}`}>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <Faits
            lignes={[
              ["Montant emprunté", euros(offre.montant)],
              ["Reçu sur ton compte", euros(offre.montantRecu)],
              ["Durée", dureeTexte(offre.dureeMois)],
              ["Remboursement", offre.mode === "in_fine" ? "In fine" : "Amortissable"],
              ["Taux", pourcent(offre.tauxAnnuel)],
              ["TEG", pourcent(offre.teg)],
              [offre.mode === "in_fine" ? "Intérêts chaque mois" : "Mensualité", euros(offre.mensualite)],
              ["Total remboursé", euros(offre.totalRembourse)],
              ["Coût total du crédit", euros(offre.coutTotalCredit)],
              ["Trésorerie après signature", euros(tresorerie + offre.montantRecu)],
            ]}
          />
          <Tableau
            entetes={[
              { texte: "Échéance" },
              { texte: "À payer", droite: true },
              { texte: "Intérêts", droite: true },
              { texte: "Capital", droite: true },
              { texte: "Restant dû", droite: true },
            ]}
          >
            {lignes.map((e, i) =>
              e === null ? (
                <tr key={`trou-${i}`} className="text-muted">
                  <td colSpan={5}>…</td>
                </tr>
              ) : (
                <tr key={e.numero}>
                  <td>{e.numero}</td>
                  <td className="text-right">{formaterEuros(e.montant)}</td>
                  <td className="text-right">{formaterEuros(e.interets)}</td>
                  <td className="text-right">{formaterEuros(e.amortissement)}</td>
                  <td className="text-right">{formaterEuros(e.capitalRestantApres)}</td>
                </tr>
              ),
            )}
          </Tableau>
        </div>
        <div className="flex flex-col gap-3">
          {ecritures.map((e) => (
            <EcritureComptable key={e.id} libelle={e.libelle} etiquette="aperçu" lignes={lignesAffichees(e)} />
          ))}
          <EncadreNotion titre="Ce que dit l'écriture">
            L&apos;argent arrive à la banque (512) et devient une dette (164) : ce n&apos;est pas un gain. Les
            frais, eux, sont une charge tout de suite ; les intérêts le seront à chaque échéance (661).
          </EncadreNotion>
          <div className="flex flex-wrap items-center gap-2">
            <Bouton variante="principal" onClick={surConfirmer} disabled={enCours}>
              {enCours ? "Signature…" : "Signer l'offre"}
            </Bouton>
            <Bouton variante="discret" onClick={surAnnuler} disabled={enCours}>
              Revenir aux offres
            </Bouton>
          </div>
          <Note>Le serveur recalcule l&apos;offre au moment de signer, avec ta situation et l&apos;€STR du jour.</Note>
        </div>
      </div>
    </Carte>
  );
}

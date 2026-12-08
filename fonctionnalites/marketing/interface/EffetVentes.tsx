import type { RapportMarketing } from "@kapital/engine";
import { Note, Vide } from "../../../noyau/interface/ui";
import { formaterEuros } from "../../../apps/web/lib/formatage";

function pourcent(x: number): string {
  const v = Math.round(x * 100);
  return `${v > 0 ? "+" : ""}${v} %`;
}

/**
 * Ticket « Effet sur les ventes » : ce que vaut un point de jauge en clients, et ce que les
 * actions du mois dernier ont rapporté. Estimations du moteur, en part de la demande.
 */
export function EffetVentes({
  plus10Notoriete,
  plus10Desirabilite,
  rapport,
  aDesProduits,
}: {
  plus10Notoriete: number;
  plus10Desirabilite: number;
  rapport: RapportMarketing | null;
  aDesProduits: boolean;
}) {
  if (!aDesProduits) return <Vide>Fixe un prix à un produit pour voir ce que ta marque rapporte en clients.</Vide>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1 text-[0.9rem]">
        <li>
          +10 de notoriété ≈ <b>{pourcent(plus10Notoriete)}</b> de clients par mois
        </li>
        <li>
          +10 de désirabilité ≈ <b>{pourcent(plus10Desirabilite)}</b> de clients par mois
        </li>
      </ul>
      {rapport && rapport.depense > 0 ? (
        <p className="text-[0.9rem]">
          <b>Le mois dernier</b>, tu as dépensé {formaterEuros(rapport.depense)} € en marketing : +
          {Math.round(rapport.pointsNotoriete)} de notoriété et {rapport.pointsDesirabilite >= 0 ? "+" : ""}
          {Math.round(rapport.pointsDesirabilite)} de désirabilité en moyenne. Sans ces actions, tu aurais environ{" "}
          <b>{pourcent(-rapport.gainClients / (1 + rapport.gainClients))}</b> de clients ce mois-ci.
        </p>
      ) : (
        <p className="text-[0.9rem] text-muted">Aucune dépense marketing le mois dernier.</p>
      )}
      <Note>
        On n&apos;achète que ce qu&apos;on connaît : la notoriété dit quelle part des clients connaît ta marque, et
        multiplie directement tes ventes. La désirabilité et l&apos;image font accepter un prix plus élevé. Les points
        gagnés continuent d&apos;agir les mois suivants, en s&apos;effaçant peu à peu. Tes ventes réelles restent
        limitées par ton stock.
      </Note>
    </div>
  );
}

import { useState } from "react";
import type { NatureProjet, ProjetBesoin } from "@kapital/engine";
import { Bouton, CLASSE_SAISIE, Champ, Options } from "../../../../noyau/interface/ui";
import { lireEuros } from "../../../../apps/web/lib/apercu-lot4";
import { libelleMois } from "../../../../apps/web/lib/cadre";
import { eurosRonds } from "../suretes/format";

// Chantier D : les projets que le joueur veut financer. Rien n'est enregistré : c'est une
// simulation, le moteur recalcule le plan à chaque changement.

export const NATURES_PROJET: ReadonlyArray<{ id: NatureProjet; titre: string; detail: string }> = [
  { id: "materiel", titre: "Du matériel", detail: "Machines, postes : servent des années." },
  { id: "boutique", titre: "Une boutique", detail: "Dépôt, travaux, premiers loyers." },
  { id: "local", titre: "Un local à acheter", detail: "Un bien qui sert 15 ans et plus." },
  { id: "stock", titre: "Un gros stock", detail: "Tissu acheté avant la saison." },
];

const titreNature = (n: NatureProjet) => NATURES_PROJET.find((x) => x.id === n)?.titre ?? n;

export function ProjetsBesoin({
  projets,
  moisCourant,
  horizon,
  onAjouter,
  onRetirer,
}: {
  projets: readonly ProjetBesoin[];
  moisCourant: number;
  horizon: number;
  onAjouter: (p: Omit<ProjetBesoin, "id">) => void;
  onRetirer: (id: string) => void;
}) {
  const [nature, setNature] = useState<NatureProjet>("materiel");
  const [montant, setMontant] = useState("");
  const [decalage, setDecalage] = useState(0);
  const lu = lireEuros(montant);
  const valide = lu !== null && lu > 0;

  return (
    <div className="flex flex-col gap-3">
      {projets.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {projets.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface-2 px-3 py-2 text-[0.88rem]"
            >
              <span>
                <b>{titreNature(p.nature)}</b> · {eurosRonds(p.montant)} · payé en {libelleMois(moisCourant + p.moisDecalage)}
              </span>
              <Bouton petit variante="discret" onClick={() => onRetirer(p.id)} aria-label={`Retirer ${titreNature(p.nature)}`}>
                Retirer
              </Bouton>
            </li>
          ))}
        </ul>
      )}
      <Options libelle="Nature du projet" valeur={nature} onChange={setNature} options={NATURES_PROJET} />
      <form
        className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (lu === null || lu <= 0) return;
          onAjouter({ nature, libelle: titreNature(nature), montant: lu, moisDecalage: decalage });
          setMontant("");
        }}
      >
        <Champ libelle="Montant (en euros)">
          <input
            className={CLASSE_SAISIE}
            inputMode="decimal"
            placeholder="12 000"
            value={montant}
            onChange={(e) => setMontant(e.target.value)}
            aria-invalid={montant !== "" && !valide}
          />
        </Champ>
        <Champ libelle="Payé en">
          <select className={CLASSE_SAISIE} value={decalage} onChange={(e) => setDecalage(Number(e.target.value))}>
            {Array.from({ length: horizon }, (_, j) => (
              <option key={j} value={j}>
                {libelleMois(moisCourant + j)}
                {j === 0 ? " (ce mois-ci)" : ""}
              </option>
            ))}
          </select>
        </Champ>
        <Bouton type="submit" variante="principal" disabled={!valide} className="sm:col-span-2">
          Ajouter au plan
        </Bouton>
      </form>
      {montant !== "" && !valide && <p className="text-[0.8rem] text-bad">Montant illisible : tape un nombre d&apos;euros.</p>}
    </div>
  );
}

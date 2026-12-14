import { phraseNote, santeNote, type NoteRisqueDetaillee } from "@kapital/engine";
import { Carte, EncadreNotion, Jauge, Puce } from "../../../../noyau/interface/ui";
import { effetNote } from "./format";
import { PastilleNote } from "./PastilleNote";

// Banque, chantier C : la note de risque et les facteurs qui l'expliquent. Tous les chiffres
// viennent du moteur (noteRisque) ; ici on ne fait que les montrer.

const TON_JAUGE = { bon: "bon", alerte: "or", critique: "critique" } as const;

export function NoteExpliquee({ note }: { note: NoteRisqueDetaillee }) {
  const sante = santeNote(note.lettre);
  const lettreSuivante = { A: null, B: "A", C: "B", D: "C", E: "D" }[note.lettre];
  return (
    <Carte surTitre="Ce que les prêteurs voient" titre="Ta note de risque">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <PastilleNote note={note} taille="grande" />
          <p className="text-[0.88rem]">{phraseNote(note.lettre)}</p>
          <Jauge
            libelle="Score"
            valeur={note.score}
            max={100}
            texte={`${note.score} / 100`}
            ton={TON_JAUGE[sante.ton]}
          />
          {note.provisoire && (
            <p className="text-[0.8rem] text-muted">
              Note <b className="text-ink">provisoire</b> : pas encore assez de mois de comptes pour te juger vraiment.
            </p>
          )}
          {lettreSuivante && note.pointsPourLettreSuivante !== undefined && (
            <p className="text-[0.8rem] text-muted">
              Encore <b className="text-ink">{note.pointsPourLettreSuivante} points</b> pour passer en {lettreSuivante}.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2">
        {note.verrous.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Ce qui bloque ta note">
            {note.verrous.map((v) => (
              <li key={v.cle} className="flex flex-col gap-0.5 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
                <span className="flex items-center justify-between gap-2 text-[0.88rem]">
                  <span>{v.libelle}</span>
                  <Puce ton="alerte">{`${v.lettreMax} au mieux`}</Puce>
                </span>
                <span className="text-[0.78rem] text-muted">→ {v.conseil}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Facteurs de la note">
          {note.facteurs.map((f) => (
            <li key={f.cle} className="flex flex-col gap-0.5 rounded-[10px] border border-line bg-surface-2 px-3 py-2">
              <span className="flex items-center justify-between gap-2 text-[0.88rem]">
                <span>{f.libelle}</span>
                <Puce ton={f.effet > 0 ? "bon" : f.effet < 0 ? "critique" : "neutre"}>
                  {effetNote(f.effet)}
                  <span className="sr-only"> points</span>
                  <span aria-hidden="true" className="font-normal">{f.effet > 0 ? " aide" : f.effet < 0 ? " pèse" : " neutre"}</span>
                </Puce>
              </span>
              {f.conseil && <span className="text-[0.78rem] text-muted">→ {f.conseil}</span>}
            </li>
          ))}
        </ul>
        </div>
      </div>
      <div className="mt-3">
        <EncadreNotion titre="La note de risque">
          Avant de prêter, une banque note ton entreprise. Kapital imite la cotation de la Banque de France :
          ce que ton activité gagne (rentabilité), en combien d&apos;années elle rembourse ta dette (capacité),
          ta dette face à tes fonds propres (solvabilité) et tes mois de trésorerie d&apos;avance (liquidité).
          Certains signaux graves bloquent la lettre, quel que soit le score. Meilleure note = taux plus bas,
          moins de garanties, plus de prêteurs qui disent oui.
        </EncadreNotion>
      </div>
    </Carte>
  );
}

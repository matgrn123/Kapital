import { santeNote, type NoteRisque } from "@kapital/engine";

// Banque, chantier C : la note de risque en une pastille (lettre + couleur + mot), réutilisable
// dans le bandeau de la page Banque. Couleur toujours accompagnée d'un mot (CONCEPTION.md).

const TON = {
  bon: { boite: "bg-good-soft text-good border-good", mot: "text-good" },
  alerte: { boite: "bg-thread-soft text-thread border-thread", mot: "text-thread" },
  critique: { boite: "bg-bad-soft text-bad border-bad", mot: "text-bad" },
} as const;

export function PastilleNote({
  note,
  taille = "normale",
  avecScore = true,
}: {
  note: Pick<NoteRisque, "lettre" | "score">;
  taille?: "normale" | "grande";
  avecScore?: boolean;
}) {
  const sante = santeNote(note.lettre);
  const t = TON[sante.ton];
  const grande = taille === "grande";
  return (
    <span className="inline-flex items-center gap-2" aria-label={`Note de risque ${note.lettre}, ${sante.mot}, ${note.score} sur 100`}>
      <span
        aria-hidden="true"
        className={`grid place-items-center rounded-[10px] border-[1.5px] font-display font-extrabold leading-none ${t.boite} ${
          grande ? "h-14 w-14 text-[2rem]" : "h-9 w-9 text-[1.3rem]"
        }`}
      >
        {note.lettre}
      </span>
      <span aria-hidden="true" className="flex flex-col leading-tight">
        <b className={`text-[0.82rem] ${t.mot}`}>{sante.mot}</b>
        {avecScore && <span className="text-[0.76rem] tabular-nums text-muted">{note.score} / 100</span>}
      </span>
    </span>
  );
}

/** Texte du Kpi « Note de risque » du bandeau : « C · à surveiller ». */
export function texteNote(note: Pick<NoteRisque, "lettre">): string {
  return `${note.lettre} · ${santeNote(note.lettre).mot}`;
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bouton, Note, Refus, Succes } from "../../../noyau/interface/ui";
import { formaterEuros } from "../../../apps/web/lib/formatage";

/** Ticket « Cohérence » : commander une étude de marché (compte 617). */
export function EtudeMarche({
  cout,
  dureeMois,
  active,
  apprentissage,
}: {
  cout: number;
  dureeMois: number;
  /** Mois restants de l'étude en cours (0 : aucune). */
  active: number;
  apprentissage: boolean;
}) {
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function commander() {
    setEnCours(true);
    setErreur(null);
    setOk(null);
    try {
      const r = await fetch("/api/actions/etude-marche", { method: "POST" });
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok || data.error) {
        setErreur(data.error ?? `Étude impossible (erreur ${r.status}).`);
        return;
      }
      setOk(`Étude commandée pour ${formaterEuros(cout)} € : valable ${dureeMois} mois.`);
      router.refresh();
    } catch {
      setErreur("Impossible de joindre le serveur. Vérifie ta connexion et réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[0.9rem]">
        {apprentissage
          ? "Pendant ta période d'apprentissage, le jeu te dit si le public croira chacun de tes messages."
          : active > 0
            ? `Ton étude de marché est valable encore ${active} mois : tu vois la crédibilité de chaque message et tes jauges exactes.`
            : "Sans étude, tu ne sais pas si le public croira tes messages, et tu ne vois tes jauges qu'à peu près."}
      </p>
      {!apprentissage && (
        <div>
          <Bouton petit onClick={commander} disabled={enCours}>
            {enCours ? "Commande…" : `Commander une étude de marché (${formaterEuros(cout)} €)`}
          </Bouton>
        </div>
      )}
      {erreur && <Refus>{erreur}</Refus>}
      {ok && <Succes>{ok}</Succes>}
      <Note>Une étude de marché est une charge (compte 617, études et recherches), valable {dureeMois} mois de jeu.</Note>
    </div>
  );
}

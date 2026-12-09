import { Suspense } from "react";
import { chargerDemandeOuverte, chargerEmprunteur, preteursV1, reglesOffresV1, reglesPretV1 } from "@kapital/server";
import { creerClientServeur } from "../../../../apps/web/lib/supabase/server";
import { lireVerrou } from "../../../../noyau/interface/partage/verrou";
import type { ContexteBanque } from "../contexte";
import { EspaceEmprunt } from "../emprunter/EspaceEmprunt";
import { FichesPreteurs } from "../emprunter/FichesPreteurs";
import { NoteExpliquee } from "../emprunter/NoteExpliquee";

// Chantier C (prêteurs et offres) : la note de risque expliquée, la demande et les offres des
// cinq prêteurs côte à côte, puis les fiches des prêteurs et la relation bancaire.
// Voir fonctionnalites/banque/decisions/C-offres.md.
export async function OngletEmprunter({ contexte }: { contexte: ContexteBanque }) {
  const supabase = await creerClientServeur();
  const [emprunteur, demande, { verrou }] = await Promise.all([
    chargerEmprunteur(supabase, {
      entrepriseId: contexte.entrepriseId,
      tresorerie: contexte.tresorerie,
      moisDecouvertConsecutifs: contexte.moisDecouvertConsecutifs,
      moisCourant: contexte.moisCourant,
    }),
    chargerDemandeOuverte(supabase, contexte.entrepriseId, contexte.maintenant),
    lireVerrou(supabase, contexte.entrepriseId, "demande_pret"),
  ]);
  const regles = reglesOffresV1();
  const preteurs = preteursV1();

  return (
    <div className="flex flex-col gap-6">
      <NoteExpliquee note={emprunteur.note} />
      <Suspense fallback={null}>
        <EspaceEmprunt
          situation={emprunteur.situation}
          estrAnnuel={emprunteur.estrAnnuel}
          preteurs={preteurs}
          reglesPret={reglesPretV1()}
          regles={regles}
          demande={demande}
          moisCourant={contexte.moisCourant}
          maintenantMs={contexte.maintenant}
          verrou={verrou}
        />
      </Suspense>
      <FichesPreteurs
        preteurs={preteurs}
        historiques={emprunteur.situation.historiques ?? []}
        reglesRelation={regles.relation}
      />
    </div>
  );
}

import { BoutonLien, Carte, EncadreNotion, Etapes } from "../../../../noyau/interface/ui";

// Aucun prêt : on dit que c'est une bonne nouvelle, puis on montre le chemin pour emprunter
// à bon escient (partir du besoin, comparer les prêteurs).

export function EtatVideDette() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Carte>
        <div className="flex flex-col items-start gap-4 py-2">
          <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-full bg-good-soft text-[1.4rem] text-good">
            ✓
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-[1.35rem] font-extrabold leading-tight">Aucune dette pour l&apos;instant</h2>
            <p className="max-w-[60ch] text-[0.92rem] text-muted">
              Ton entreprise ne doit rien aux prêteurs. Un emprunt n&apos;est ni bon ni mauvais en soi : il est utile
              s&apos;il finance un projet qui rapporte plus que ce qu&apos;il coûte.
            </p>
          </div>
          <Etapes
            etapes={[
              "Calcule ton besoin : ce qu'il te manque, et pour combien de temps.",
              "Compare les prêteurs : taux, mensualité, coût total, garanties.",
              "Suis ta dette ici : chaque prêt, chaque échéance, ton niveau d'endettement.",
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <BoutonLien href="/banque?onglet=besoin" variante="principal">
              Calculer mon besoin
            </BoutonLien>
            <BoutonLien href="/banque?onglet=emprunter">Voir les offres de prêt</BoutonLien>
          </div>
        </div>
      </Carte>
      <EncadreNotion titre="L'effet de levier">
        Si ton activité rapporte plus que le taux du prêt, emprunter augmente la rentabilité de l&apos;argent des
        associés. Si elle rapporte moins, le levier joue à l&apos;envers et creuse les pertes.
      </EncadreNotion>
    </div>
  );
}

import {
  DESCRIPTION_COVENANTS,
  DESCRIPTION_SURETES,
  expositionSurete,
  type ConstatCovenant,
} from "@kapital/engine";
import { Alerte, Carte, Jauge, Puce, SurTitre } from "../../../../noyau/interface/ui";
import { libelleMois } from "../../../../apps/web/lib/cadre";
import type { PretGaranti } from "../../serveur/garanties/lecture";
import { eurosRonds, LIBELLE_OBJET, SANTE_COVENANT, seuilCovenant, valeurCovenant } from "../suretes/format";

// Chantier D : un prêt, ses sûretés (ce qu'elles couvrent, ce que tu risques aujourd'hui) et ses
// covenants (jauge « marge avant manquement »). Affichage seulement.

const pourcent = (x: number) => `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;

export function CartePretGaranti({ pret, ebeMesurable }: { pret: PretGaranti; ebeMesurable: boolean }) {
  const rembourse = pret.capitalInitial > 0 ? 1 - pret.capitalRestant / pret.capitalInitial : 0;
  const titre = `Prêt ${LIBELLE_OBJET[pret.objet]?.toLowerCase() ?? pret.objet} · ${eurosRonds(pret.capitalInitial)}`;
  return (
    <Carte
      surTitre={pret.preteur ? `Prêteur : ${pret.preteur}` : "Prêt en cours"}
      titre={titre}
      action={pret.statut !== "actif" ? <Puce ton="critique">{pret.statut === "defaut" ? "en défaut" : pret.statut}</Puce> : undefined}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Jauge
            libelle={`Reste dû ${eurosRonds(pret.capitalRestant)} · ${pourcent(pret.tauxAnnuel)} sur ${pret.dureeMois} mois`}
            valeur={Math.round(rembourse * 100)}
            max={100}
            texte={`${Math.round(rembourse * 100)} % remboursé`}
            compacte
          />
        </div>

        {pret.suite && pret.suite.consequence !== "aucune" && (
          <Alerte ton={pret.suite.consequence === "exigible" ? "critique" : "alerte"}>
            {pret.suite.consequence === "exigible"
              ? `Covenant non respecté ${pret.suite.manquementsConsecutifs} mois de suite (fin ${libelleMois(pret.suite.mois)}) : le prêteur peut exiger tout le capital restant dû.`
              : `Avertissement du prêteur (fin ${libelleMois(pret.suite.mois)}) : un covenant n'est pas respecté. Corrige-le avant la prochaine fin de mois, sinon le prêteur pourra exiger tout le capital.`}
          </Alerte>
        )}

        <section className="flex flex-col gap-2">
          <SurTitre>Ce que tu as donné en garantie</SurTitre>
          {pret.suretes.length === 0 ? (
            <p className="text-[0.86rem] text-muted">
              Aucune sûreté : ce prêt ne repose que sur ta signature. Si tu ne paies plus, le prêteur devra passer
              par le juge pour se faire payer, sans priorité sur les autres créanciers.
            </p>
          ) : (
            <ul className="m-0 grid list-none gap-2 p-0 md:grid-cols-2">
              {pret.suretes.map((s) => {
                const d = DESCRIPTION_SURETES[s.type];
                const engage = expositionSurete(s, pret.capitalRestant);
                return (
                  <li key={s.type} className="flex flex-col gap-1 rounded-[10px] border border-line bg-surface-2 px-3 py-2.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <b className="text-[0.9rem]">{d.nom}</b>
                      <Puce ton={d.nature === "personnelle" ? "accent" : "neutre"}>
                        {d.nature === "personnelle" ? "sûreté personnelle" : "sûreté réelle"}
                      </Puce>
                    </span>
                    <span className="text-[0.82rem] tabular-nums">
                      Couvre {eurosRonds(s.montantCouvert)} · engagé aujourd&apos;hui <b>{eurosRonds(engage)}</b>
                    </span>
                    <span className="text-[0.82rem]">{d.phrase}</span>
                    <span className="text-[0.8rem] text-muted">
                      <b className="font-semibold text-bad">Si tu ne paies plus</b> : {d.risque}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <SurTitre>Tes engagements (covenants)</SurTitre>
          {pret.constats.length === 0 ? (
            <p className="text-[0.86rem] text-muted">Aucun covenant dans ce contrat.</p>
          ) : (
            <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 xl:grid-cols-3">
              {pret.constats.map((c) => (
                <LigneCovenant key={c.type} c={c} enAttente={c.type === "dette_sur_ebe_max" && !ebeMesurable} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </Carte>
  );
}

function LigneCovenant({ c, enAttente }: { c: ConstatCovenant; enAttente: boolean }) {
  const d = DESCRIPTION_COVENANTS[c.type];
  if (enAttente) {
    return (
      <li className="flex flex-col gap-1 text-[0.84rem]">
        <b>{d.nom}</b>
        <span className="text-muted">Mesuré à ta première fin de mois (il faut un mois clos pour connaître ton EBE).</span>
      </li>
    );
  }
  const s = SANTE_COVENANT[c.statut];
  const marge = Math.max(0, Math.round(c.marge * 100));
  return (
    <li className="flex flex-col gap-1.5">
      <Jauge
        libelle={<b>{d.nom}</b>}
        valeur={marge}
        max={100}
        ton={s.jauge}
        texte={c.statut === "manque" ? "seuil dépassé · dangereux" : `${marge} % de marge · ${s.mot}`}
      />
      <span className="text-[0.8rem] text-muted">
        Aujourd&apos;hui {valeurCovenant(c.type, c.valeur)}, promis {seuilCovenant({ type: c.type, seuil: c.seuil })}. {d.phrase}
      </span>
    </li>
  );
}

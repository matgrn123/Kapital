import type {
  ActiviteAnnuelleDette,
  CleRatioDette,
  MoisCalendrierDette,
  RatioDette,
  SyntheseDette,
} from "@kapital/engine";
import { finDuMoisLisible } from "../../../../apps/web/lib/cadre";
import { Carte, Puce, Resultat } from "../../../../noyau/interface/ui";
import { CLASSES_TON, JaugeRatio } from "./JaugeRatio";
import { NIVEAUX, VERDICTS, eurosArrondis, phraseCauses } from "./affichage";

// Vue d'ensemble : un verdict en une phrase, trois chiffres, trois jauges.

const ORDRE: readonly CleRatioDette[] = ["detteSurFondsPropres", "anneesRemboursement", "partCaRemboursements"];

export function VerdictDette({
  synthese,
  activite,
  fondsPropres,
  prochainMois,
  maintenant,
}: {
  synthese: SyntheseDette;
  activite: ActiviteAnnuelleDette | null;
  fondsPropres: number;
  prochainMois: MoisCalendrierDette | null;
  maintenant: number;
}) {
  const verdict = VERDICTS[synthese.verdict];
  const niveau = synthese.verdict === "sans_dette" ? NIVEAUX.sain : NIVEAUX[synthese.verdict];
  const causes = phraseCauses(synthese.ratiosEnCause);

  return (
    <Carte className={`border-l-4 ${CLASSES_TON[niveau.ton].bordure}`}>
      <div className="flex flex-col gap-5">
        <header className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Puce ton={niveau.ton}>
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${CLASSES_TON[niveau.ton].fond}`} />
              {synthese.verdict === "sans_dette" ? "sans dette" : niveau.mot}
            </Puce>
            <h2 className="font-display text-[1.35rem] font-extrabold leading-tight">{verdict.titre}</h2>
          </div>
          {causes && <p className="text-[0.95rem]">{causes}</p>}
          <p className="text-[0.88rem] text-muted">{verdict.conseil}</p>
        </header>

        <div className="grid grid-cols-1 gap-4 border-y border-line py-4 sm:grid-cols-3">
          <Resultat
            libelle="Dette totale"
            valeur={eurosArrondis(synthese.detteTotale)}
            detail={`${synthese.nbPretsEnCours} prêt${synthese.nbPretsEnCours > 1 ? "s" : ""} en cours · capital restant dû`}
          />
          <Resultat
            libelle="À rembourser sur 12 mois"
            valeur={eurosArrondis(synthese.remboursements12Mois)}
            detail={`dont ${eurosArrondis(synthese.interets12Mois)} d'intérêts`}
          />
          <Resultat
            libelle={prochainMois?.enRetard ? "Échéance non payée" : "Prochaine échéance"}
            valeur={prochainMois ? eurosArrondis(prochainMois.total) : "—"}
            detail={prochainMois ? finDuMoisLisible(prochainMois.mois, maintenant) : "rien à payer"}
          />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {ORDRE.map((cle) => (
            <JaugeRatio
              key={cle}
              cle={cle}
              ratio={synthese.ratios[cle]}
              explication={explication(cle, synthese.ratios[cle], synthese, activite, fondsPropres)}
            />
          ))}
        </div>
      </div>
    </Carte>
  );
}

/** Une phrase sous chaque jauge, avec les chiffres qui la composent. */
function explication(
  cle: CleRatioDette,
  r: RatioDette,
  s: SyntheseDette,
  activite: ActiviteAnnuelleDette | null,
  fondsPropres: number,
): string {
  if (cle === "detteSurFondsPropres") {
    if (r.valeur === null || s.detteTotale === 0) {
      return `Ce que tu dois aux prêteurs, comparé à tes fonds propres (${eurosArrondis(fondsPropres)} : capital apporté et bénéfices gardés).`;
    }
    return `Pour 1 € de fonds propres (${eurosArrondis(fondsPropres)} au total), tu dois ${r.valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} € aux prêteurs.`;
  }
  if (cle === "anneesRemboursement") {
    const rex = activite ? ` Résultat d'exploitation : ${eurosArrondis(activite.resultatExploitation)} par an.` : "";
    return `Le temps qu'il faudrait pour rembourser toute ta dette avec ton résultat d'exploitation.${rex}`;
  }
  const ca = activite ? ` Ventes : ${eurosArrondis(activite.chiffreAffaires)} par an.` : "";
  if (r.valeur !== null && s.detteTotale > 0) {
    const sur100 = Math.round(r.valeur * 100);
    return `Sur 100 € de ventes, ${sur100} € partent dans les échéances des 12 prochains mois.${ca}`;
  }
  return `La part de tes ventes qui part dans les échéances des 12 prochains mois.${ca}`;
}

import type { ScoreEsg as Score } from "@kapital/engine";
import { Jauge, Note, Vide } from "../../../noyau/interface/ui";

/** Note ESG de la marque : la note globale, ses trois parties, et ce qui la tire vers le bas. */
export function ScoreEsg({ score }: { score: Score | null }) {
  if (!score) {
    return (
      <Vide>
        Pas encore de note : elle se calcule à partir de tes achats de matière et de tes fabrications des 12 derniers
        mois.
      </Vide>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Jauge libelle="Score ESG" valeur={score.total} max={100} ton="accent" texte={`${Math.round(score.total)} / 100`} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Jauge compacte libelle="Environnement" valeur={score.e} max={100} ton="accent" texte={`${Math.round(score.e)}`} />
        <Jauge compacte libelle="Social" valeur={score.s} max={100} ton="accent" texte={`${Math.round(score.s)}`} />
        <Jauge compacte libelle="Gouvernance" valeur={score.g} max={100} ton="accent" texte={`${Math.round(score.g)}`} />
      </div>
      {score.causes.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-[0.85rem] font-semibold">Ce qui tire ta note vers le bas</p>
          <ul className="list-disc pl-5 text-[0.85rem]">
            {score.causes.slice(0, 3).map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <Note>
        La note ne s&apos;achète pas : elle vient de ce que tu achètes et de l&apos;endroit où tu fais coudre. Elle tire
        peu à peu l&apos;axe « éthique » de ton image : une campagne écolo ne tient pas longtemps si tes produits viennent
        d&apos;ateliers mal notés.
      </Note>
    </div>
  );
}

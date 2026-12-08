import {
  AXES_IMAGE,
  estimationJauge,
  imageBrouillee,
  resumeImage,
  type AxeImage,
  type ImageMarque as Image,
  type ReglesImage,
  type ReglesSuiviMarque,
} from "@kapital/engine";
import { Jauge, Message, Note } from "../../../noyau/interface/ui";

const NOMS_AXES: Record<AxeImage, string> = {
  luxe: "Luxe",
  tendance: "Tendance",
  ethique: "Éthique",
  prixBas: "Petits prix",
};

/** Ce que la marque évoque : une phrase, les quatre axes (à une tranche près) et l'alerte d'image brouillée. */
export function ImageDeMarque({
  image,
  regles,
  suivi,
}: {
  image: Image | undefined;
  regles: ReglesImage;
  suivi: ReglesSuiviMarque;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[0.95rem] font-semibold">{resumeImage(image, regles)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {AXES_IMAGE.map((axe) => {
          const est = estimationJauge(image?.[axe] ?? 0, suivi);
          return (
            <Jauge
              key={axe}
              compacte
              libelle={NOMS_AXES[axe]}
              valeur={est.milieu}
              max={100}
              ton={axe === "prixBas" ? "or" : "accent"}
              texte={`entre ${est.min} et ${est.max}`}
            />
          );
        })}
      </div>
      {imageBrouillee(image, regles) && (
        <Message ton="erreur">
          Ton image dit à la fois « luxe » et « petits prix » : le public ne sait plus quoi penser. Tant que ça dure, ta
          désirabilité baisse de {regles.malusIncoherenceMois} points par mois.
        </Message>
      )}
      <Note>
        Chaque action pousse l&apos;image : les promotions vers les petits prix, les réseaux sociaux et les influenceurs vers
        la tendance, l&apos;image de marque et les relations presse vers le luxe. La qualité de tes produits la tire aussi :
        des produits bas de gamme te donnent une image de petits prix, quoi que dise ta publicité.
      </Note>
    </div>
  );
}

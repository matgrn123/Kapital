import { chargerParametresV1 } from "@kapital/content";
import {
  coefficientsSalairesDepuisParametres,
  evaluerEmbauche,
  postesEquipesAteliers,
  postesLibres,
  type DecisionEmbauche,
} from "@kapital/engine";
import { ok, refuse, type ContexteValidation, type Result } from "../../../../noyau/serveur/types.js";
import { verifierDeblocage } from "../../../../noyau/serveur/validations/verrouEtape.js";

/** Message montré au joueur quand aucun poste n'est libre pour un artisan (3D-3). */
export const MESSAGE_AUCUN_POSTE_LIBRE =
  "Pose d'abord un poste de travail dans ton atelier (écran Atelier) : tous tes postes sont occupés.";

/** Message montré au joueur qui veut embaucher un vendeur sans boutique (AE-10). */
export const MESSAGE_SANS_BOUTIQUE =
  "Un vendeur travaille en boutique : ouvre d'abord une boutique (écran Magasin). Tu peux l'embaucher pendant les travaux.";

/**
 * 3D-3 (décision du 25 novembre 2026) : embaucher un ARTISAN sans poste libre est REFUSÉ. Les
 * postes sont les modules « poste » posés dans le plan de l'atelier (atelier/effetsPlan) ; un
 * encadrant n'occupe pas de poste et reste embauchable. 3D-7 : les postes libres se comptent sur
 * tous les locaux de la société.
 * Autres refus : salaire sous le SMIC, ou trésorerie sous la réserve (paramètre
 * embauche_reserve_mois_cout_employeur × coût employeur calculé par le moteur).
 */
export function validerEmbauche(
  ctx: ContexteValidation,
  d: DecisionEmbauche,
): Result {
  const verrou = verifierDeblocage(ctx, "embauche");
  if (!verrou.ok) return verrou;
  // AE-10 : un vendeur travaille en boutique ; sans boutique ouverte ou en travaux, refus.
  if (d.poste === "vendeur" && (ctx.entreprise.pointsDeVente ?? []).length === 0) {
    return refuse("sans_boutique", MESSAGE_SANS_BOUTIQUE);
  }
  if (
    d.poste === "artisan" &&
    postesLibres(ctx.entreprise.salaries, postesEquipesAteliers(ctx.entreprise.ateliers)) === 0
  ) {
    return refuse("aucun_poste_libre", MESSAGE_AUCUN_POSTE_LIBRE);
  }
  const params = chargerParametresV1();
  const moisReserve = params["embauche_reserve_mois_cout_employeur"]?.valeur;
  if (moisReserve === undefined || !(moisReserve >= 0)) {
    return refuse("parametre_manquant", "Paramètre embauche_reserve_mois_cout_employeur manquant.");
  }
  const r = evaluerEmbauche(
    d.salaireBrutMensuel,
    ctx.entreprise.tresorerie,
    coefficientsSalairesDepuisParametres(params),
    moisReserve,
  );
  return r.ok ? ok() : refuse(r.code, r.message);
}

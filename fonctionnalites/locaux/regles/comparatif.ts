import type { Parametres } from "@kapital/content";
import { genererEcheancier } from "../../banque/regles/calculs.js";
import { centimes, type Centimes } from "../../../noyau/regles/types/primitifs.js";
import { apportMinimal, fraisAcquisition, parametresAchatDepuis } from "./achat.js";
import { cautionBancaire, depotDeGarantie, parametresBailDepuis } from "./bail.js";
import { amenagementAmortiAu } from "./entree.js";

// Louer ou acheter le même local pendant quelques mois : ce que chaque choix coûte en résultat
// (charges, intérêts, amortissements) et en argent sorti de la banque. Fonction pure, pour l'écran
// Locaux ; les montants sont ceux des mêmes règles que les routes (bail, achat, entrée).

export type ComparatifLouerAcheter = {
  /** Durée comparée (au plus la durée du prêt). */
  readonly mois: number;
  /** Louer : loyers, charges et amortissement de l'aménagement. */
  readonly coutLouer: Centimes;
  /** Acheter : intérêts, amortissement de la construction (avec les frais), de l'aménagement, entretien. */
  readonly coutAcheter: Centimes;
  readonly sortiesLouer: Centimes;
  readonly sortiesAcheter: Centimes;
  /** Valeur de la construction après amortissement (achat). */
  readonly valeurRestante: Centimes;
  /** Capital restant dû à la fin de la durée comparée (achat). */
  readonly detteRestante: Centimes;
  /** À la signature du bail : dépôt + caution + aménagement. */
  readonly entreeLouer: Centimes;
  /** À l'achat : apport minimal + frais d'achat + aménagement. */
  readonly entreeAcheter: Centimes;
};

export function comparatifLouerAcheter(a: {
  readonly loyer: Centimes;
  readonly charges: Centimes;
  readonly prixAchat: Centimes;
  readonly amenagement: Centimes;
  /** Taux annuel du prêt immobilier. */
  readonly tauxAnnuel: number;
  readonly horizonMois: number;
  readonly params: Parametres;
}): ComparatifLouerAcheter | null {
  const pb = parametresBailDepuis(a.params);
  const pa = parametresAchatDepuis(a.params);
  const apportMin = apportMinimal(a.prixAchat, pa);
  const pret = a.prixAchat - apportMin;
  if (pret <= 0) return null;

  const frais = fraisAcquisition(a.prixAchat, pa);
  const echeancier = genererEcheancier(centimes(pret), a.tauxAnnuel, pa.dureePretMois);
  const mois = Math.min(a.horizonMois, echeancier.length);
  const echeances = echeancier.slice(0, mois);
  const interets = echeances.reduce((s, e) => s + e.interets, 0);
  const mensualites = echeances.reduce((s, e) => s + e.montant, 0);

  const amortissementAmenagement = amenagementAmortiAu(a.amenagement, mois, pb.amortissementAmenagementMois);
  const baseConstruction = a.prixAchat + frais;
  const amortissementConstruction = Math.round((baseConstruction * mois) / pa.dureeAmortissementMois);

  const entreeLouer = depotDeGarantie(a.loyer, pb) + cautionBancaire(a.loyer, pb) + a.amenagement;
  const entreeAcheter = apportMin + frais + a.amenagement;
  return {
    mois,
    coutLouer: centimes(mois * (a.loyer + a.charges) + amortissementAmenagement),
    coutAcheter: centimes(interets + amortissementConstruction + mois * a.charges + amortissementAmenagement),
    sortiesLouer: centimes(entreeLouer + mois * (a.loyer + a.charges)),
    sortiesAcheter: centimes(entreeAcheter + mensualites + mois * a.charges),
    valeurRestante: centimes(baseConstruction - amortissementConstruction),
    detteRestante: centimes(echeances[mois - 1]?.capitalRestantApres ?? 0),
    entreeLouer: centimes(entreeLouer),
    entreeAcheter: centimes(entreeAcheter),
  };
}

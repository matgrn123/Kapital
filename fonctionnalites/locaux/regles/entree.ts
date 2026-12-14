import type { EcritureComptable } from "../../../noyau/regles/comptabilite/types.js";
import type { Bail } from "../../../noyau/regles/types/entreprise.js";
import { centimes, type Centimes, type MoisJeu } from "../../../noyau/regles/types/primitifs.js";
import { suffixeLocal } from "./achat.js";
import { ecritureSignatureBail } from "./bail.js";

// Ce que coûte l'entrée dans un local loué : dépôt de garantie, caution bancaire (argent bloqué,
// rendu en fin de bail) et aménagement (immobilisé en 2135 puis amorti en 28135). Fonctions pures.

export type CoutEntreeBail = {
  readonly depot: Centimes;
  readonly caution: Centimes;
  readonly amenagement: Centimes;
  /** Ce qui sort de la banque le jour de la signature. */
  readonly total: Centimes;
};

export function coutEntreeBail(bail: Bail): CoutEntreeBail {
  const caution = bail.cautionBancaire ?? centimes(0);
  const amenagement = bail.amenagement ?? centimes(0);
  return {
    depot: bail.depotGarantie,
    caution,
    amenagement,
    total: centimes(bail.depotGarantie + caution + amenagement),
  };
}

/**
 * Signature : une écriture par poste (dépôt 275 / 512, caution 275 / 512, aménagement 2135 / 512).
 * Un montant nul ne donne pas d'écriture : un ancien bail sans caution ni aménagement garde la seule
 * écriture du dépôt.
 */
export function ecrituresSignatureBail(
  idEntreprise: string,
  mois: MoisJeu,
  bail: Bail,
  /** 3D-7 : identifiant du local signé (absent = un seul local). */
  idLocal?: string,
): EcritureComptable[] {
  const cout = coutEntreeBail(bail);
  const suffixe = suffixeLocal(idLocal);
  const ecritures: EcritureComptable[] = [];
  if (cout.depot > 0) ecritures.push(ecritureSignatureBail(idEntreprise, mois, bail, idLocal));
  if (cout.caution > 0) {
    ecritures.push({
      id: `bail_caution_${mois}_${idEntreprise}${suffixe}`,
      mois,
      libelle: "Caution bancaire (argent bloqué, rendu en fin de bail)",
      lignes: [
        { compte: "275", sens: "debit", montant: cout.caution },
        { compte: "512", sens: "credit", montant: cout.caution },
      ],
    });
  }
  if (cout.amenagement > 0) {
    ecritures.push({
      id: `amenagement_local_${mois}_${idEntreprise}${suffixe}`,
      mois,
      libelle: "Aménagement du local",
      lignes: [
        { compte: "2135", sens: "debit", montant: cout.amenagement },
        { compte: "512", sens: "credit", montant: cout.amenagement },
      ],
    });
  }
  return ecritures;
}

/**
 * Part de l'aménagement déjà amortie `numero` mois après le départ (signature ou achat) : cumul
 * arrondi, plafonné à la durée. Sert aussi aux contrôles du banc d'essai.
 */
export function amenagementAmortiAu(amenagement: Centimes, numero: number, dureeMois: number): number {
  const n = Math.min(Math.max(numero, 0), dureeMois);
  return Math.round((amenagement * n) / dureeMois);
}

/**
 * Amortissement linéaire de l'aménagement, de la clôture suivant la signature (ou l'achat) jusqu'à la
 * fin de la durée. La somme des mensualités fait exactement le montant payé.
 */
export function ecritureAmortissementAmenagement(
  idEntreprise: string,
  mois: MoisJeu,
  amenagement: Centimes,
  /** Mois de la signature du bail ou de l'achat. */
  moisDepart: MoisJeu,
  dureeMois: number,
  /** 3D-7 : identifiant du local (absent = un seul local). */
  idLocal?: string,
): EcritureComptable | null {
  const numero = mois - moisDepart;
  if (amenagement <= 0 || numero < 1 || numero > dureeMois) return null;
  const montant = amenagementAmortiAu(amenagement, numero, dureeMois) - amenagementAmortiAu(amenagement, numero - 1, dureeMois);
  if (montant <= 0) return null;
  return {
    id: `amort_amenagement_${mois}_${idEntreprise}${suffixeLocal(idLocal)}`,
    mois,
    libelle: "Amortissement de l'aménagement",
    lignes: [
      { compte: "681", sens: "debit", montant: centimes(montant) },
      { compte: "28135", sens: "credit", montant: centimes(montant) },
    ],
  };
}

/**
 * Fin de bail : l'aménagement reste chez le bailleur. 2135 et 28135 sont soldés, la valeur restante
 * (non amortie) part en charge (675). À passer à la clôture du dernier mois, après l'amortissement du mois.
 */
export function ecritureSortieAmenagement(
  idEntreprise: string,
  mois: MoisJeu,
  bail: Bail,
  dureeAmortissementMois: number,
  /** 3D-7 : identifiant du local (absent = un seul local). */
  idLocal?: string,
): EcritureComptable | null {
  const amenagement = bail.amenagement ?? centimes(0);
  if (amenagement <= 0) return null;
  const amorti = amenagementAmortiAu(amenagement, mois - bail.moisSignature, dureeAmortissementMois);
  const reste = amenagement - amorti;
  const lignes: EcritureComptable["lignes"][number][] = [];
  if (reste > 0) lignes.push({ compte: "675", sens: "debit", montant: centimes(reste) });
  if (amorti > 0) lignes.push({ compte: "28135", sens: "debit", montant: centimes(amorti) });
  lignes.push({ compte: "2135", sens: "credit", montant: amenagement });
  return {
    id: `sortie_amenagement_${mois}_${idEntreprise}${suffixeLocal(idLocal)}`,
    mois,
    libelle: "Sortie de l'aménagement (fin de bail)",
    lignes,
  };
}

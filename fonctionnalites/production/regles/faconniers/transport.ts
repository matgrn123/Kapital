// Ticket « Transport et douane » (validé le 14 décembre 2026). Une commande hors de France paie un
// transport par pièce et, hors Union européenne, des droits de douane. Les droits et le transport
// s'ajoutent au coût d'achat du stock ; la TVA à l'import (20 %) est autoliquidée puis récupérée :
// elle ne coûte rien, on la calcule seulement pour l'afficher.
import { centimes, type Centimes } from "../../../../noyau/regles/types/index.js";
import type { Parametres } from "@kapital/content";
import { parametreObligatoire } from "../../../../noyau/regles/moteur/fabrication.js";

export type ModeTransport = "aucun" | "camion" | "bateau";
/** ue : marché unique, sans douane ; accord : droits à 0 % (préférences UE, union douanière) ; standard : tarif commun. */
export type RegimeDouane = "ue" | "accord" | "standard";

export type FraisApproche = {
  readonly transport: Centimes;
  readonly droits: Centimes;
  readonly tvaImport: Centimes;
  /** Ce qui s'ajoute au coût d'achat : transport + droits (la TVA d'import n'en fait pas partie). */
  readonly total: Centimes;
};

export function fraisApproche(e: {
  quantite: number;
  prixParPiece: Centimes;
  modeTransport: ModeTransport;
  regimeDouane: RegimeDouane;
  params: Parametres;
}): FraisApproche {
  const parPiece =
    e.modeTransport === "aucun"
      ? 0
      : parametreObligatoire(
          e.params,
          e.modeTransport === "bateau" ? "transport_bateau_par_piece_centimes" : "transport_camion_par_piece_centimes",
        );
  const transport = centimes(Math.round(e.quantite * parPiece));
  const valeurMarchandise = e.quantite * e.prixParPiece;
  const taux = e.regimeDouane === "standard" ? parametreObligatoire(e.params, "droits_douane_standard") : 0;
  const droits = centimes(Math.round(valeurMarchandise * taux));
  const tvaImport =
    e.regimeDouane === "ue" ? centimes(0) : centimes(Math.round((valeurMarchandise + transport + droits) * parametreObligatoire(e.params, "tva_standard")));
  return { transport, droits, tvaImport, total: centimes(transport + droits) };
}

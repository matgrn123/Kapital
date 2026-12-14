import type { Parametres } from "@kapital/content";
import type { Centimes } from "../../../noyau/regles/types/primitifs.js";
import type { LettreNote, TypeSurete } from "./types.js";

// Prime de risque d'un prêt (decisions/E-note-financements.md), en version simple de la méthode
// des banques (Bâle) : prime = probabilité de défaillance à 1 an × perte du prêteur en cas de défaut.
// La défaillance vient de la lettre (taux observés par la Banque de France pour les cotes
// correspondantes) ; la perte baisse avec les sûretés, selon ce que chacune rapporterait vraiment
// (mêmes décotes que l'appel des sûretés). Une garantie compte donc beaucoup pour une note faible
// et presque rien pour une note A.

export type ReglesRisque = {
  /** Probabilité de défaillance à 1 an par lettre (ratio). */
  readonly defaut: Readonly<Record<LettreNote, number>>;
  /** Part du capital perdue par un prêteur sans garantie en cas de défaut. */
  readonly perteSansGarantie: number;
  /** Part du montant couvert qu'une sûreté rapporte en cas de défaut. */
  readonly recuperation: Readonly<Record<TypeSurete, number>>;
};

function ratio(params: Parametres, cle: string): number {
  const p = params[cle];
  if (!p) throw new Error(`Paramètre manquant : ${cle}.`);
  if (!(Number.isFinite(p.valeur) && p.valeur >= 0 && p.valeur <= 1)) {
    throw new Error(`Paramètre ${cle} : doit être entre 0 et 1, reçu ${p.valeur}.`);
  }
  return p.valeur;
}

export function reglesRisqueDepuis(params: Parametres): ReglesRisque {
  const defaut = {
    A: ratio(params, "note_defaut_a"),
    B: ratio(params, "note_defaut_b"),
    C: ratio(params, "note_defaut_c"),
    D: ratio(params, "note_defaut_d"),
    E: ratio(params, "note_defaut_e"),
  };
  if (!(defaut.A <= defaut.B && defaut.B <= defaut.C && defaut.C <= defaut.D && defaut.D <= defaut.E)) {
    throw new Error("La défaillance doit croître de la note A à la note E.");
  }
  const materiel = 1 - ratio(params, "surete_decote_vente_forcee_materiel");
  return {
    defaut,
    perteSansGarantie: ratio(params, "note_perte_sans_garantie"),
    recuperation: {
      hypotheque: 1 - ratio(params, "surete_decote_vente_forcee_local"),
      nantissement_materiel: materiel,
      nantissement_fonds: materiel,
      gage_stocks: 1 - ratio(params, "surete_decote_vente_forcee_stocks"),
      caution_dirigeant: ratio(params, "surete_recuperation_caution_dirigeant"),
      garantie_publique: ratio(params, "surete_recuperation_garantie_publique"),
    },
  };
}

const arrondiTaux = (x: number) => Math.round(x * 1e6) / 1e6 + 0;

/** Prime de risque d'un prêt sans aucune garantie (ratio annuel). */
export function primeSansGarantie(lettre: LettreNote, r: ReglesRisque): number {
  return arrondiTaux(r.defaut[lettre] * r.perteSansGarantie);
}

/** Part de la perte du prêteur qu'une sûreté efface : montant couvert × ce qu'elle rapporte ÷ montant du prêt. */
export function partPerteEffacee(
  s: { readonly type: TypeSurete; readonly montantCouvert: Centimes | number },
  montant: number,
  r: ReglesRisque,
): number {
  if (montant <= 0) return 0;
  return Math.min(Math.max(0, s.montantCouvert) / montant, 1) * r.recuperation[s.type];
}

/** Baisse de la prime qu'apporte une sûreté (ratio annuel). */
export function baissePrimeSurete(
  lettre: LettreNote,
  s: { readonly type: TypeSurete; readonly montantCouvert: Centimes | number },
  montant: number,
  r: ReglesRisque,
): number {
  return arrondiTaux(primeSansGarantie(lettre, r) * partPerteEffacee(s, montant, r));
}

/** Prime de risque une fois des sûretés données (jamais négative). */
export function primeApresSuretes(
  lettre: LettreNote,
  suretes: readonly { readonly type: TypeSurete; readonly montantCouvert: Centimes | number }[],
  montant: number,
  r: ReglesRisque,
): number {
  const efface = Math.min(
    suretes.reduce((s, x) => s + partPerteEffacee(x, montant, r), 0),
    1,
  );
  return arrondiTaux(primeSansGarantie(lettre, r) * (1 - efface));
}

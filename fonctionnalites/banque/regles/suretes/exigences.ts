import type { ContexteSuretes, Covenant, SureteExigee } from "../types.js";

// Chantier D (sûretés). Squelette : le chantier C (offres) appelle cette fonction pour
// remplir chaque offre ; le chantier D la remplit. Signature figée.

export type ExigencesPreteur = {
  readonly suretes: readonly SureteExigee[];
  readonly covenants: readonly Covenant[];
};

export function exigencesPourOffre(_contexte: ContexteSuretes): ExigencesPreteur {
  return { suretes: [], covenants: [] };
}

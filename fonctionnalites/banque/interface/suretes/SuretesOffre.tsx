import type { Covenant, SureteExigee } from "@kapital/engine";

// Chantier D. Rendu par le chantier C dans chaque offre : liste des sûretés (obligatoires et
// facultatives) et des covenants. Signature figée ; le chantier D remplit le contenu.
// `choisies` : types des sûretés facultatives acceptées ; `surChoix` absent = lecture seule.
export function SuretesOffre(_props: {
  suretes: readonly SureteExigee[];
  covenants: readonly Covenant[];
  choisies?: readonly string[];
  surChoix?: (type: string, accepte: boolean) => void;
}) {
  return null;
}

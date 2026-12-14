import { chargerParametresV1 } from "@kapital/content";
import { reglesRemboursementDepuis, type ReglesRemboursement } from "@kapital/engine";

let regles: ReglesRemboursement | undefined;

/** Chantier B : règles du remboursement anticipé, du report et des incidents (paramètres sourcés). */
export function reglesRemboursementV1(): ReglesRemboursement {
  regles ??= reglesRemboursementDepuis(chargerParametresV1());
  return regles;
}

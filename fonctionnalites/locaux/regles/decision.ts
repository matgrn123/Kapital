import type { CategorieBatiment, Parametres, TypeBatiment } from "@kapital/content";
import { parametresBailDepuis } from "./bail.js";
import { prixSelonVille, VILLES, type PrixLocal, type Ville } from "./ville.js";

// Ce que le joueur demande à l'écran Locaux (louer ou acheter tel local, dans telle ville) : la
// décision, avant tout appel à la base. Fonction pure, utilisée par les routes louer-local et
// acheter-local. Le magasin (boutique) passe par l'écran Magasin, pas par ici.

/** Local proposé quand l'ancienne demande (sans bâtiment) arrive encore. */
export const BATIMENT_PAR_DEFAUT = "petit_atelier";

/** Les catégories que cette action sait louer ou acheter (table workshops). */
export type CategorieLocal = Extract<CategorieBatiment, "atelier" | "usine" | "bureau">;
const CATEGORIES_LOCAL: readonly CategorieBatiment[] = ["atelier", "usine", "bureau"];

export type DemandeLocation = {
  readonly mode: "louer" | "acheter";
  /** Identifiant du catalogue ; absent = le petit atelier. */
  readonly batimentId: unknown;
  /** « petite » ou « grande » ; absente = petite. */
  readonly ville: unknown;
  readonly etapeEntreprise: number;
  readonly catalogue: readonly TypeBatiment[];
  readonly params: Parametres;
};

export type CodeRefusLocation = "batiment_inconnu" | "magasin_ailleurs" | "ville_invalide" | "etape_insuffisante";

export type DecisionLocation =
  | {
      readonly ok: true;
      readonly batiment: TypeBatiment;
      readonly categorie: CategorieLocal;
      readonly ville: Ville;
      /** Prix dans la ville choisie (la petite ville = le catalogue). */
      readonly prix: PrixLocal;
      /** Verrou d'étape de l'action : louer_atelier ou achat_local. */
      readonly verrou: "louer_atelier" | "achat_local";
      /** Postes de couture posés à la signature (aucun dans un bureau). */
      readonly nombreMachines: number;
    }
  | { readonly ok: false; readonly code: CodeRefusLocation; readonly message: string; readonly status: 400 | 403 };

export function decisionLocation(d: DemandeLocation): DecisionLocation {
  const id = d.batimentId === undefined ? BATIMENT_PAR_DEFAUT : d.batimentId;
  const batiment = typeof id === "string" ? d.catalogue.find((b) => b.id === id) : undefined;
  if (!batiment) return { ok: false, code: "batiment_inconnu", message: "Local inconnu.", status: 400 };

  if (batiment.categorie === "boutique") {
    return {
      ok: false,
      code: "magasin_ailleurs",
      message: "Un magasin s'ouvre depuis l'écran Magasin, pas depuis cette action.",
      status: 400,
    };
  }
  if (!CATEGORIES_LOCAL.includes(batiment.categorie)) {
    return { ok: false, code: "batiment_inconnu", message: "Ce type de local n'est pas encore proposé.", status: 400 };
  }

  const villeDemandee = d.ville === undefined ? "petite" : d.ville;
  const ville = VILLES.find((v) => v === villeDemandee);
  if (!ville) {
    return { ok: false, code: "ville_invalide", message: "Ville inconnue : choisis la petite ou la grande ville.", status: 400 };
  }

  if (batiment.etape_debloquee > d.etapeEntreprise) {
    return {
      ok: false,
      code: "etape_insuffisante",
      message: `Ce local se débloque à l'étape ${batiment.etape_debloquee} (vous êtes à l'étape ${d.etapeEntreprise}).`,
      status: 403,
    };
  }

  const categorie = batiment.categorie as CategorieLocal;
  return {
    ok: true,
    batiment,
    categorie,
    ville,
    prix: prixSelonVille(batiment, ville, d.params),
    verrou: d.mode === "louer" ? "louer_atelier" : "achat_local",
    nombreMachines: categorie === "bureau" ? 0 : parametresBailDepuis(d.params).machinesALaSignature,
  };
}

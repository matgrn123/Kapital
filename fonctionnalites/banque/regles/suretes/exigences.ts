import { chargerParametresV1 } from "@kapital/content";
import { centimes, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import { baissePrimeSurete } from "../risque.js";
import type { ContexteSuretes, Covenant, LettreNote, SureteExigee, TypeSurete } from "../types.js";
import {
  reglesCovenantsDepuis,
  reglesSuretesDepuis,
  type ReglesCovenants,
  type ReglesSuretes,
} from "./regles.js";

// Chantier D (sûretés). Le chantier C (offres) appelle `exigencesPourOffre` pour remplir chaque
// offre. Signature figée : un seul argument ; les chiffres viennent des paramètres sourcés.
// Les règles sont écrites dans decisions/D-besoin-garanties.md (« Quelles sûretés, quand »).

export type ExigencesPreteur = {
  readonly suretes: readonly SureteExigee[];
  readonly covenants: readonly Covenant[];
};

export type ReglesExigences = {
  readonly suretes: ReglesSuretes;
  readonly covenants: ReglesCovenants;
};

let reglesParDefaut: ReglesExigences | undefined;

/** Règles lues une fois dans parametres-v1.json (fichier statique : la fonction reste pure). */
export function reglesExigencesV1(): ReglesExigences {
  if (!reglesParDefaut) {
    const params = chargerParametresV1();
    reglesParDefaut = { suretes: reglesSuretesDepuis(params), covenants: reglesCovenantsDepuis(params) };
  }
  return reglesParDefaut;
}

export function exigencesPourOffre(contexte: ContexteSuretes): ExigencesPreteur {
  return exigencesPourOffreAvecRegles(contexte, reglesExigencesV1());
}

type NiveauRisque = "faible" | "moyen" | "fort";

function niveauRisque(lettre: LettreNote): NiveauRisque {
  if (lettre === "A" || lettre === "B") return "faible";
  if (lettre === "C") return "moyen";
  return "fort";
}

const arrondiTaux = (x: number) => Math.round(x * 1e6) / 1e6;

/** Même calcul, avec des règles données (tests, banc d'essai). */
export function exigencesPourOffreAvecRegles(c: ContexteSuretes, r: ReglesExigences): ExigencesPreteur {
  const rs = r.suretes;
  const montant = Math.max(0, Math.trunc(c.montant));
  if (montant <= 0) return { suretes: [], covenants: [] };
  const risque = niveauRisque(c.note.lettre);
  const banque = c.profil === "banque";
  // Petit prêt d'une banque à une entreprise sûre : aucune sûreté réelle imposée.
  const petit = banque && risque === "faible" && montant < rs.seuilMontantSuretesReelles;

  const suretes: SureteExigee[] = [];
  const ajouter = (type: TypeSurete, obligatoire: boolean, couvert: number, cout: number) => {
    const montantCouvert = Math.min(montant, Math.max(0, Math.round(couvert)));
    if (montantCouvert <= 0) return;
    suretes.push({
      type,
      obligatoire,
      // Facultative : ce qu'elle retire de la prime de risque (défaillance de la note × perte effacée).
      // Imposée : 0 ici, elle est déjà comptée dans la prime de l'offre.
      baisseTaux: obligatoire ? 0 : baissePrimeSurete(c.note.lettre, { type, montantCouvert }, montant, rs.risque),
      montantCouvert: centimes(montantCouvert),
      cout: centimes(Math.max(0, Math.round(cout))),
    });
  };

  // 1. Sûretés réelles, d'abord sur ce que le prêt finance.
  if (c.objet === "immobilier") {
    // Hypothèque légale spéciale du prêteur de deniers (C. civ. art. 2402, 2°) sur le local acheté.
    ajouter("hypotheque", true, montant, montant * rs.hypothequeFraisRatio);
  } else if (c.valeurLocauxPossedes > 0 && montant >= rs.seuilMontantSuretesReelles) {
    // Hypothèque conventionnelle sur un local déjà possédé (C. civ. art. 2409 et s.) : toujours au choix.
    const couvert = Math.min(montant, c.valeurLocauxPossedes);
    ajouter("hypotheque", false, couvert, couvert * rs.hypothequeFraisRatio);
  }

  if (c.objet === "equipement") {
    // Gage sans dépossession du matériel financé (C. civ. art. 2333 et s.).
    ajouter("nantissement_materiel", !petit, montant, rs.nantissementFrais);
  }

  if (c.objet === "tresorerie" && c.valeurStocks > 0) {
    // Gage des stocks de droit commun (C. civ. art. 2333 et 2342).
    const obligatoire = !banque || risque === "fort";
    ajouter("gage_stocks", obligatoire, c.valeurStocks * rs.gageStocksRatioCouverture, rs.nantissementFrais);
  }

  if (c.objet === "tresorerie" && c.valeurMateriel > 0) {
    // Nantissement du fonds de commerce, matériel désigné compris (C. com. art. L142-1 et L142-2).
    const obligatoire = (!banque && risque !== "faible") || (banque && risque === "fort");
    ajouter("nantissement_fonds", obligatoire, c.valeurMateriel * rs.nantissementRatioCouverture, rs.nantissementFrais);
  }

  // 2. Sûretés personnelles : la caution du dirigeant, bornée par ses moyens (C. civ. art. 2300).
  const cautionObligatoire = !banque || risque !== "faible";
  ajouter(
    "caution_dirigeant",
    cautionObligatoire,
    Math.min(montant * rs.cautionQuotite, rs.cautionCapaciteDirigeant),
    0,
  );

  // 3. Garantie publique (fictive, inspirée de Bpifrance) : seulement pour un prêt bancaire.
  if (banque && c.objet !== "immobilier" && ["B", "C", "D"].includes(c.note.lettre)) {
    const couvert = Math.round(montant * rs.garantiePubliqueQuotite);
    const duree = Math.max(1, Math.trunc(c.dureeMois));
    // Commission sur l'encours moyen d'un prêt amortissable : couvert × (durée + 1) / (2 × durée), sur durée / 12 ans.
    const commission = (couvert * rs.garantiePubliqueCommissionAnnuelle * (duree + 1)) / 24;
    ajouter("garantie_publique", c.note.lettre === "D", couvert, commission);
  }

  suretes.sort((a, b) => Number(b.obligatoire) - Number(a.obligatoire));
  return { suretes, covenants: covenantsPourOffre(c, montant, risque, r.covenants) };
}

function covenantsPourOffre(
  c: ContexteSuretes,
  montant: number,
  risque: NiveauRisque,
  r: ReglesCovenants,
): Covenant[] {
  const covenants: Covenant[] = [];
  const seuils = r.parProfil[c.profil];
  const gros = montant >= r.seuilMontant || c.profil === "fonds";
  if (gros) {
    covenants.push({ type: "dette_sur_fonds_propres_max", seuil: seuils.detteSurFondsPropresMax });
    if (c.dureeMois >= r.dureeMinMoisDetteSurEbe) {
      covenants.push({ type: "dette_sur_ebe_max", seuil: seuils.detteSurEbeMax });
    }
  }
  if ((c.objet === "tresorerie" && gros) || risque === "fort") {
    covenants.push({ type: "tresorerie_min", seuil: Math.round(montant * r.tresorerieMinRatioMontant) });
  }
  return covenants;
}

// --------------------------------------------------------------- Aides pour les offres

/** Types des sûretés facultatives que le joueur a cochées (les autres sont ignorés). */
function estChoisie(s: SureteExigee, choisies: readonly string[]): boolean {
  return s.obligatoire || choisies.includes(s.type);
}

/** Sûretés finalement données : les obligatoires et les facultatives acceptées. */
export function suretesRetenues(
  suretes: readonly SureteExigee[],
  choisies: readonly string[],
): readonly SureteExigee[] {
  return suretes.filter((s) => estChoisie(s, choisies));
}

/** Baisse totale du taux annuel apportée par les sûretés facultatives acceptées. */
export function suretesBaisseTaux(suretes: readonly SureteExigee[], choisies: readonly string[]): number {
  return arrondiTaux(
    suretes.filter((s) => !s.obligatoire && choisies.includes(s.type)).reduce((t, s) => t + s.baisseTaux, 0),
  );
}

/** Coût payé à la signature pour les sûretés retenues (frais d'acte, commission). */
export function suretesCout(suretes: readonly SureteExigee[], choisies: readonly string[]): Centimes {
  return centimes(suretesRetenues(suretes, choisies).reduce((t, s) => t + s.cout, 0));
}

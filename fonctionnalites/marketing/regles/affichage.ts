import type { Parametres } from "@kapital/content";
import type { EtapeEntreprise, ImageMarque } from "../../../noyau/regles/types/entreprise.js";
import { centimes, type Centimes } from "../../../noyau/regles/types/primitifs.js";
import type { EffetMarketing } from "./types.js";

// Ticket « Affichage urbain » (validé le 9 déc. 2026, améliorations 1 et 2 retenues).
// Une campagne d'affichage = un réseau (abribus, métro, grands panneaux), un nombre d'affiches et
// une durée en semaines. Le prix suit les affiches et les semaines ; l'effet suit les contacts
// (passants qui voient l'affiche). Réservée pour le mois suivant, elle a les bons emplacements ;
// lancée tout de suite, il ne reste que les moins bons. Autour d'une boutique ouverte, elle y fait
// venir du monde. Le marché n'a pas encore de villes : l'affichage touche tout le marché.
// Fonctions pures, chiffres lus dans les paramètres affichage_*.

export const RESEAUX_AFFICHAGE = ["abribus", "metro", "grands_panneaux"] as const;
export type ReseauAffichage = (typeof RESEAUX_AFFICHAGE)[number];

export const NOMS_RESEAUX_AFFICHAGE: Readonly<Record<ReseauAffichage, string>> = {
  abribus: "Abribus",
  metro: "Métro",
  grands_panneaux: "Grands panneaux (4 × 3 m)",
};

const JOURS_PAR_SEMAINE = 7;

export function estReseauAffichage(x: unknown): x is ReseauAffichage {
  return typeof x === "string" && (RESEAUX_AFFICHAGE as readonly string[]).includes(x);
}

export type ReglesReseauAffichage = {
  /** Prix d'une affiche pendant une semaine (centimes). */
  readonly prixAfficheSemaine: Centimes;
  /** Passants qui voient une affiche en une semaine (bons emplacements). */
  readonly contactsAfficheSemaine: number;
  readonly etapeMinimum: EtapeEntreprise;
  readonly affichesMin: number;
  readonly affichesMax: number;
  readonly kNotoriete: number;
  readonly kDesirabilite: number;
};

export type ReglesAffichage = {
  readonly reseaux: Readonly<Record<ReseauAffichage, ReglesReseauAffichage>>;
  /** Valeur de 1 000 contacts (centimes) : convertit les contacts en euros pour l'effet. */
  readonly cpmReference: Centimes;
  readonly semainesMax: number;
  /** Part des contacts perdue quand la campagne part tout de suite (restes d'emplacements). */
  readonly malusDerniereMinute: number;
  /** Hausse maximale de la fréquentation d'une boutique grâce aux affiches autour. */
  readonly bonusBoutiquePlafond: number;
  readonly joursParMois: number;
};

export function reglesAffichageDepuisParametres(params: Parametres): ReglesAffichage {
  const lire = (cle: string): number => {
    const p = params[cle];
    if (!p) throw new Error(`Paramètre manquant : ${cle}`);
    return p.valeur;
  };
  const etape = (cle: string): EtapeEntreprise => {
    const n = lire(cle);
    if (n !== 0 && n !== 1 && n !== 2 && n !== 3) throw new Error(`${cle} doit être une étape de 0 à 3, reçu ${n}.`);
    return n;
  };
  const reseau = (nom: ReseauAffichage, kN: string, kD: string): ReglesReseauAffichage => ({
    prixAfficheSemaine: centimes(lire(`affichage_${nom}_prix_affiche_semaine`)),
    contactsAfficheSemaine: lire(`affichage_${nom}_contacts_affiche_semaine`),
    etapeMinimum: etape(`affichage_${nom}_etape_min`),
    affichesMin: lire(`affichage_${nom}_affiches_min`),
    affichesMax: lire(`affichage_${nom}_affiches_max`),
    kNotoriete: lire(kN),
    kDesirabilite: lire(kD),
  });
  const malus = lire("affichage_malus_derniere_minute");
  if (!(malus >= 0 && malus < 1)) throw new Error(`affichage_malus_derniere_minute doit être entre 0 et 1 (exclu), reçu ${malus}.`);
  return {
    reseaux: {
      abribus: reseau("abribus", "affichage_abribus_k_notoriete", "affichage_abribus_k_desirabilite"),
      // Le métro garde les coefficients de l'ancienne action « affichage dans le métro ».
      metro: reseau("metro", "marketing_k_notoriete_affichage_metro", "marketing_k_desirabilite_affichage_metro"),
      grands_panneaux: reseau(
        "grands_panneaux",
        "affichage_grands_panneaux_k_notoriete",
        "affichage_grands_panneaux_k_desirabilite",
      ),
    },
    cpmReference: centimes(lire("affichage_cpm_reference")),
    semainesMax: lire("affichage_semaines_max"),
    malusDerniereMinute: malus,
    bonusBoutiquePlafond: lire("affichage_bonus_boutique_plafond"),
    joursParMois: lire("disponibilite_jours_par_mois"),
  };
}

export type ChoixAffichage = {
  readonly reseau: ReseauAffichage;
  readonly affiches: number;
  readonly semaines: number;
  /** Vrai : réservée pour le mois suivant (bons emplacements). Faux : tout de suite. */
  readonly reservee: boolean;
};

export type CampagneAffichage = {
  readonly prix: Centimes;
  readonly contacts: number;
  /** Ce que coûtent 1 000 contacts avec ce réseau et ces emplacements (centimes, affichage). */
  readonly coutPourMilleContacts: number;
  /** Part des contacts gardée (1 si réservée, 1 − malus sinon). */
  readonly qualiteEmplacements: number;
};

/** Prix et contacts d'une campagne. */
export function campagneAffichage(c: ChoixAffichage, r: ReglesAffichage): CampagneAffichage {
  const rr = r.reseaux[c.reseau];
  const qualite = c.reservee ? 1 : 1 - r.malusDerniereMinute;
  const prix = centimes(rr.prixAfficheSemaine * c.affiches * c.semaines);
  const contacts = Math.floor(rr.contactsAfficheSemaine * c.affiches * c.semaines * qualite);
  return { prix, contacts, coutPourMilleContacts: contacts > 0 ? (prix * 1000) / contacts : 0, qualiteEmplacements: qualite };
}

export type RefusAffichage = { readonly ok: false; readonly code: string; readonly message: string };

/** Règles d'une campagne : réseau débloqué, nombre d'affiches et de semaines autorisés. */
export function verifierCampagneAffichage(
  c: ChoixAffichage,
  etape: number,
  r: ReglesAffichage,
): { readonly ok: true } | RefusAffichage {
  const rr = r.reseaux[c.reseau];
  if (etape < rr.etapeMinimum) {
    return {
      ok: false,
      code: "etape_insuffisante",
      message: `${NOMS_RESEAUX_AFFICHAGE[c.reseau]} se débloque à l'étape ${rr.etapeMinimum} (tu es à l'étape ${etape}).`,
    };
  }
  if (!Number.isInteger(c.affiches) || c.affiches < rr.affichesMin || c.affiches > rr.affichesMax) {
    return {
      ok: false,
      code: "affiches_invalides",
      message: `${NOMS_RESEAUX_AFFICHAGE[c.reseau]} : de ${rr.affichesMin} à ${rr.affichesMax} affiches.`,
    };
  }
  if (!Number.isInteger(c.semaines) || c.semaines < 1 || c.semaines > r.semainesMax) {
    return { ok: false, code: "semaines_invalides", message: `Une campagne dure de 1 à ${r.semainesMax} semaines.` };
  }
  return { ok: true };
}

/** Valeur en euros des contacts, au prix de référence : c'est elle qui fait l'effet. */
function eurosEquivalents(contacts: number, r: ReglesAffichage): number {
  return (Math.max(0, contacts) * r.cpmReference) / 1000 / 100;
}

/** Montant équivalent (centimes) des contacts : sert à l'image perçue, comme une dépense. */
export function montantEquivalentAffichage(contacts: number, r: ReglesAffichage): Centimes {
  return centimes(Math.round(eurosEquivalents(contacts, r) * 100));
}

/**
 * Effet d'une campagne sur les jauges : k du réseau × ln(1 + contacts en euros) × facteur
 * (cohérence du message). Un réseau qui donne plus de contacts par euro rapporte plus.
 */
export function effetAffichage(
  contacts: number,
  reseau: ReseauAffichage,
  r: ReglesAffichage,
  facteur = 1,
): EffetMarketing {
  const rr = r.reseaux[reseau];
  const m = Math.log(1 + eurosEquivalents(contacts, r));
  return { deltaNotoriete: rr.kNotoriete * m * facteur, deltaDesirabilite: rr.kDesirabilite * m * facteur };
}

/**
 * Hausse de fréquentation d'une boutique pendant le mois, grâce aux affiches autour :
 * plafond × C / (C + P), où C = contacts du mois et P = passants du mois devant la boutique.
 * 0 sans contacts ; jamais au-delà du plafond.
 */
export function bonusFrequentationBoutique(contactsMois: number, passantsParJour: number, r: ReglesAffichage): number {
  if (!(contactsMois > 0)) return 0;
  const passantsMois = Math.max(0, passantsParJour) * r.joursParMois;
  return (r.bonusBoutiquePlafond * contactsMois) / (contactsMois + passantsMois);
}

/** Effet d'une campagne réservée, appliqué à la clôture du mois qui précède son départ. */
export type CampagneReservee = {
  readonly id: string;
  readonly deltaNotoriete: number;
  readonly deltaDesirabilite: number;
  readonly image?: ImageMarque;
};

/** Lit l'effet enregistré d'une campagne réservée (jsonb), sinon null. */
export function campagneReserveeDepuisDonnees(id: string, x: unknown): CampagneReservee | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const n = Number(o["notoriete"]);
  const d = Number(o["desirabilite"]);
  if (!Number.isFinite(n) || !Number.isFinite(d)) return null;
  const im = o["image"] as Record<string, unknown> | undefined;
  const image =
    im && typeof im === "object"
      ? {
          luxe: Number(im["luxe"]) || 0,
          tendance: Number(im["tendance"]) || 0,
          ethique: Number(im["ethique"]) || 0,
          prixBas: Number(im["prixBas"]) || 0,
        }
      : undefined;
  return { id, deltaNotoriete: n, deltaDesirabilite: d, ...(image ? { image } : {}) };
}

/** Jours de la semaine : sert à l'écran (contacts par jour). */
export function contactsParJour(contacts: number, semaines: number): number {
  return semaines > 0 ? Math.round(contacts / (semaines * JOURS_PAR_SEMAINE)) : 0;
}

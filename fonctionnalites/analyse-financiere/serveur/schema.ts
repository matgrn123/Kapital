import { z } from "zod";
import { IDS_INDICATEURS } from "../regles/grille";

// Sortie de l'IA : chaque affirmation cite sa page. Validée par zod avant tout enregistrement.
const affirmation = z.object({
  texte: z.string().min(1),
  page: z.number().int().min(1),
});

export const analyseTexteSchema = z.object({
  modeleEconomique: z.array(affirmation),
  strategie: z.array(affirmation),
  risques: z.array(affirmation),
  concurrents: z.array(z.object({ nom: z.string().min(1), page: z.number().int().min(1) })),
  concentration: z.array(affirmation),
  prix: z.array(affirmation),
  gouvernance: z.array(affirmation),
  horsBilanLitiges: z.array(affirmation),
  objectifsDirection: z.array(affirmation),
  repartition: z.array(affirmation),
  detteEcheances: z.array(affirmation),
});
export type AnalyseTexte = z.infer<typeof analyseTexteSchema>;

/** Rubriques ajoutées après la première version : absentes des analyses déjà enregistrées. */
export const RUBRIQUES_AJOUTEES = ["concentration", "prix", "gouvernance", "horsBilanLitiges", "objectifsDirection", "repartition", "detteEcheances"] as const;

/** Analyse telle qu'elle peut être relue dans la base (anciennes analyses sans les nouvelles rubriques). */
export type AnalyseStockee = Pick<AnalyseTexte, "modeleEconomique" | "strategie" | "risques" | "concurrents"> & Partial<AnalyseTexte>;

/** Vrai si l'analyse enregistrée date d'avant les nouvelles rubriques (on peut la compléter). */
export const analyseACompleter = (a: AnalyseStockee): boolean => RUBRIQUES_AJOUTEES.some((k) => a[k] === undefined);

/** Retire toute affirmation dont la page n'a pas été envoyée à l'IA (page inventée). */
export function garderPagesValides(a: AnalyseTexte, pagesEnvoyees: ReadonlyArray<number>): { analyse: AnalyseTexte; retirees: number } {
  const ok = new Set(pagesEnvoyees);
  let retirees = 0;
  const filtre = <T extends { page: number }>(l: T[]) => l.filter((x) => (ok.has(x.page) ? true : (retirees++, false)));
  return {
    analyse: {
      modeleEconomique: filtre(a.modeleEconomique),
      strategie: filtre(a.strategie),
      risques: filtre(a.risques),
      concurrents: filtre(a.concurrents),
      concentration: filtre(a.concentration),
      prix: filtre(a.prix),
      gouvernance: filtre(a.gouvernance),
      horsBilanLitiges: filtre(a.horsBilanLitiges),
      objectifsDirection: filtre(a.objectifsDirection),
      repartition: filtre(a.repartition),
      detteEcheances: filtre(a.detteEcheances),
    },
    retirees,
  };
}

export const corpsSociete = z.object({
  nom: z.string().trim().min(1).max(200),
  ticker: z.string().trim().max(20).optional(),
  isin: z.string().trim().max(20).optional(),
});

export const corpsDocument = z.object({
  societeId: z.string().uuid(),
  exercice: z.number().int().min(1990).max(2100),
  type: z.enum(["deu", "esef"]),
  chemin: z.string().min(3).max(500),
  nomFichier: z.string().min(1).max(300),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  tailleOctets: z.number().int().positive(),
});

const entierOpt = z.number().int().optional();
export const corpsChiffres = z.object({
  societeId: z.string().uuid(),
  exercice: z.number().int().min(1990).max(2100),
  chiffres: z.object({
    chiffreAffaires: entierOpt, resultatExploitation: entierOpt, dotationsAmortissements: entierOpt,
    resultatNet: entierOpt, resultatNetPartGroupe: entierOpt, totalActif: entierOpt, passifCourant: entierOpt,
    capitauxPropres: entierOpt, detteFinanciere: entierOpt, tresorerie: entierOpt, fluxOperationnel: entierOpt,
    investissements: entierOpt, dividendesVerses: entierOpt, nombreActions: entierOpt,
    ecartsAcquisition: entierOpt, detteCourte: entierOpt, dettesLocatives: entierOpt, effectifs: entierOpt,
  }),
});

export const corpsCours = z.object({
  societeId: z.string().uuid(),
  dateCours: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  coursCentimes: z.number().int().positive(),
});

export const corpsReglages = z.object({
  plafondMensuelCentimesUsd: z.number().int().min(0).max(10_000_000).optional(),
  criteres: z
    .array(z.object({
      id: z.string().min(1).max(40),
      indicateur: z.enum(IDS_INDICATEURS),
      sens: z.enum(["min", "max"]),
      seuil: z.number().finite(),
    }))
    .max(30)
    .optional(),
  hypothesesDcf: z.record(z.string(), z.number().finite()).optional(),
});

export const corpsAnalyser = z.object({ documentId: z.string().uuid(), confirmer: z.boolean().default(false), relancer: z.boolean().default(false) });
export const corpsLireEsef = z.object({ documentId: z.string().uuid() });

const dateIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const corpsNotes = z.object({
  societeId: z.string().uuid(),
  concurrents: z
    .array(z.object({
      nom: z.string().trim().min(1).max(100),
      per: z.number().positive().max(1000).optional(),
      veSurEbit: z.number().positive().max(1000).optional(),
      date: dateIso,
    }))
    .max(30),
  dirigeants: z
    .array(z.object({
      date: dateIso,
      nom: z.string().trim().min(1).max(100),
      sens: z.enum(["achat", "vente"]),
      montantCentimes: z.number().int().min(0).optional(),
      note: z.string().trim().max(300).optional(),
    }))
    .max(100),
  chiffresTexte: z.object({
    partPremierClient: z
      .object({ valeur: z.number().min(0).max(1), page: z.number().int().min(1), exercice: z.number().int().min(1990).max(2100) })
      .optional(),
  }),
});

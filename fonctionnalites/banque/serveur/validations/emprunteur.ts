import type { SupabaseClient } from "@supabase/supabase-js";
import { chargerParametresV1, chargerPreteursV1 } from "@kapital/content";
import {
  centimes,
  entreesNoteDepuis,
  estLevierNegociation,
  estModeRemboursement,
  estObjetPret,
  noteRisque,
  reglesOffresDepuis,
  situationComptable,
  type HistoriquePreteur,
  type LevierNegociation,
  type ModeRemboursement,
  type NegociationAppliquee,
  type NoteRisqueDetaillee,
  type ObjetPret,
  type Preteur,
  type ReglesOffres,
  type SituationEmprunteur,
} from "@kapital/engine";
import { chargerLignesGrandLivreSupabase } from "../../../autres/tableau-de-bord/serveur/indicateurs.js";
import { reglesPretV1 } from "./demandePret.js";

// Banque, chantier C : ce que le serveur lit pour chiffrer les offres (page et actions).
// Les calculs sont faits par le moteur (regles/offres) ; ici on ne fait que charger et assembler.

let reglesOffresParDefaut: ReglesOffres | undefined;
let preteursParDefaut: readonly Preteur[] | undefined;

export function reglesOffresV1(): ReglesOffres {
  reglesOffresParDefaut ??= reglesOffresDepuis(chargerParametresV1());
  return reglesOffresParDefaut;
}

export function preteursV1(): readonly Preteur[] {
  preteursParDefaut ??= chargerPreteursV1();
  return preteursParDefaut;
}

/** Une demande déposée aux prêteurs (table loan_requests). */
export type DemandeEnregistree = {
  readonly id: string;
  readonly objet: ObjetPret;
  readonly montant: number;
  readonly dureeMois: number;
  readonly mode: ModeRemboursement;
  readonly creeLeMs: number;
  readonly expireLeMs: number;
  /** Négociations déjà tentées, par prêteur. */
  readonly negociations: Readonly<Record<string, ResultatNegociationEnregistre>>;
};

export type ResultatNegociationEnregistre = NegociationAppliquee & {
  readonly chances: number;
  readonly message: string;
};

export type DonneesEmprunteur = {
  readonly entrepriseId: string;
  readonly moisCourant: number;
  readonly estrAnnuel: number;
  readonly note: NoteRisqueDetaillee;
  readonly situation: SituationEmprunteur;
};

type LignePret = {
  id: string;
  capital_restant_centimes: number;
  statut: string;
  preteur_id?: string | null;
  /** Impayés en cours (colonne de la migration 0047, chantier B). */
  incidents?: number | null;
};

/** Échéances mensuelles des prêts en cours : la prochaine échéance à venir de chaque prêt actif. */
export function echeancesMensuellesDepuis(
  prets: readonly Pick<LignePret, "id" | "statut">[],
  echeances: readonly { loan_id: string; numero: number; mensualite_centimes: number; statut: string }[],
): number {
  const actifs = new Set(prets.filter((p) => p.statut === "actif").map((p) => p.id));
  const prochaine = new Map<string, { numero: number; montant: number }>();
  for (const e of echeances) {
    if (!actifs.has(e.loan_id) || e.statut !== "a_venir") continue;
    const deja = prochaine.get(e.loan_id);
    if (!deja || e.numero < deja.numero) prochaine.set(e.loan_id, { numero: e.numero, montant: Number(e.mensualite_centimes) });
  }
  return [...prochaine.values()].reduce((s, x) => s + x.montant, 0);
}

/** Impayés en cours, tous prêts confondus (un prêt en défaut compte pour ses impayés). */
export function incidentsDepuisPrets(prets: readonly LignePret[]): number {
  return prets.reduce((s, p) => s + Math.max(0, Number(p.incidents ?? 0)), 0);
}

/** Historique par prêteur : prêts signés et échéances payées (prêts sans prêteur ignorés). */
export function historiquesDepuisPrets(
  prets: readonly LignePret[],
  echeancesPayees: readonly { loan_id: string }[],
): HistoriquePreteur[] {
  const preteurDuPret = new Map(prets.filter((p) => p.preteur_id).map((p) => [p.id, p.preteur_id as string]));
  const parPreteur = new Map<string, { prets: number; echeancesPayees: number; incidents: number }>();
  for (const id of new Set(preteurDuPret.values())) parPreteur.set(id, { prets: 0, echeancesPayees: 0, incidents: 0 });
  for (const p of prets) {
    if (!p.preteur_id) continue;
    const h = parPreteur.get(p.preteur_id)!;
    h.prets++;
    h.incidents += Math.max(0, Number(p.incidents ?? 0));
  }
  for (const e of echeancesPayees) {
    const preteur = preteurDuPret.get(e.loan_id);
    if (preteur) parPreteur.get(preteur)!.echeancesPayees++;
  }
  return [...parPreteur].map(([preteurId, h]) => ({ preteurId, ...h }));
}

function lireNegociations(brut: unknown): Record<string, ResultatNegociationEnregistre> {
  const sortie: Record<string, ResultatNegociationEnregistre> = {};
  if (typeof brut !== "object" || brut === null) return sortie;
  for (const [preteurId, v] of Object.entries(brut as Record<string, unknown>)) {
    const n = v as Partial<ResultatNegociationEnregistre> | null;
    if (n && estLevierNegociation(n.levier) && typeof n.reussi === "boolean") {
      sortie[preteurId] = {
        levier: n.levier,
        reussi: n.reussi,
        chances: Number(n.chances ?? 0),
        message: String(n.message ?? ""),
      };
    }
  }
  return sortie;
}

/** Ligne de loan_requests → demande ; null si la ligne est illisible. */
export function demandeDepuisLigne(l: Record<string, unknown> | null | undefined): DemandeEnregistree | null {
  if (!l) return null;
  const objet = l["objet"];
  const mode = l["mode"];
  const creeLeMs = Date.parse(String(l["cree_le"]));
  const expireLeMs = Date.parse(String(l["expire_le"]));
  if (!estObjetPret(objet) || !estModeRemboursement(mode) || !Number.isFinite(creeLeMs) || !Number.isFinite(expireLeMs)) {
    return null;
  }
  return {
    id: String(l["id"]),
    objet,
    mode,
    montant: Number(l["montant_centimes"]),
    dureeMois: Number(l["duree_mois"]),
    creeLeMs,
    expireLeMs,
    negociations: lireNegociations(l["negociations"]),
  };
}

/** €STR du jour (market_data) ; à défaut, la valeur de secours des paramètres. */
async function lireEstr(supabase: SupabaseClient, secours: number): Promise<number> {
  const { data } = await supabase
    .from("market_data")
    .select("valeur")
    .eq("donnee", "estr_annuel")
    .lte("date_effet", new Date().toISOString().slice(0, 10))
    .order("date_effet", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lu = Number((data as { valeur?: unknown } | null)?.valeur);
  return Number.isFinite(lu) ? lu : secours;
}

/**
 * Charge tout ce que les prêteurs regardent : trésorerie, dette et échéances en cours, comptabilité
 * (fonds propres, capital, EBE, CAF, charges, mois clos, biens gageables), découverts, relation avec
 * chaque prêteur, €STR.
 * `incidents` : incidents de paiement (chantier B), 0 en attendant.
 */
export async function chargerEmprunteur(
  supabase: SupabaseClient,
  a: {
    readonly entrepriseId: string;
    readonly tresorerie: number;
    readonly moisDecouvertConsecutifs: number;
    readonly moisCourant: number;
    readonly incidents?: number;
  },
): Promise<DonneesEmprunteur> {
  // « * » : les colonnes de la migration 0048 (preteur_id…) sont lues quand elles existent.
  const [{ data: pretsBruts }, lignes, estrAnnuel] = await Promise.all([
    supabase.from("loans").select("*").eq("company_id", a.entrepriseId),
    chargerLignesGrandLivreSupabase(supabase, a.entrepriseId),
    lireEstr(supabase, reglesPretV1().estrDeSecoursAnnuel),
  ]);
  const prets = (pretsBruts ?? []) as LignePret[];
  const avecPreteur = prets.filter((p) => p.preteur_id).map((p) => p.id);
  const actifs = prets.filter((p) => p.statut === "actif").map((p) => p.id);
  const [{ data: payees }, { data: aVenir }] = await Promise.all([
    avecPreteur.length
      ? supabase.from("loan_schedules").select("loan_id").in("loan_id", avecPreteur).eq("statut", "payee")
      : Promise.resolve({ data: [] as { loan_id: string }[] }),
    actifs.length
      ? supabase
          .from("loan_schedules")
          .select("loan_id, numero, mensualite_centimes, statut")
          .in("loan_id", actifs)
          .eq("statut", "a_venir")
          .order("numero", { ascending: true })
      : Promise.resolve({ data: [] as { loan_id: string; numero: number; mensualite_centimes: number; statut: string }[] }),
  ]);

  const detteEnCours = prets
    .filter((p) => p.statut === "actif")
    .reduce((s, p) => s + Number(p.capital_restant_centimes), 0);
  const compta = situationComptable(lignes, a.moisCourant);
  const tresorerie = centimes(Math.round(a.tresorerie));
  const note = noteRisque(
    entreesNoteDepuis(compta, {
      dette: centimes(detteEnCours),
      tresorerie,
      moisDecouvertConsecutifs: a.moisDecouvertConsecutifs,
      incidentsPaiement: a.incidents ?? incidentsDepuisPrets(prets),
    }),
    reglesOffresV1().note,
  );
  return {
    entrepriseId: a.entrepriseId,
    moisCourant: a.moisCourant,
    estrAnnuel,
    note,
    situation: {
      tresorerie,
      detteEnCours: centimes(detteEnCours),
      note,
      cafAnnuelle: compta.cafAnnuelClos,
      echeancesMensuellesEnCours: centimes(
        echeancesMensuellesDepuis(prets, (aVenir ?? []) as { loan_id: string; numero: number; mensualite_centimes: number; statut: string }[]),
      ),
      noteProvisoire: note.provisoire,
      valeurStocks: compta.valeurStocks,
      valeurMateriel: compta.valeurMateriel,
      valeurLocauxPossedes: compta.valeurLocauxPossedes,
      historiques: historiquesDepuisPrets(prets, (payees ?? []) as { loan_id: string }[]),
    },
  };
}

/** La dernière demande encore ouverte et valable de l'entreprise (null : aucune, ou table absente). */
export async function chargerDemandeOuverte(
  supabase: SupabaseClient,
  entrepriseId: string,
  maintenantMs: number,
): Promise<DemandeEnregistree | null> {
  const { data, error } = await supabase
    .from("loan_requests")
    .select("*")
    .eq("company_id", entrepriseId)
    .eq("statut", "ouverte")
    .gt("expire_le", new Date(maintenantMs).toISOString())
    .order("cree_le", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return demandeDepuisLigne(data as Record<string, unknown> | null);
}

/* ------------------------------------------------------- corps des actions */

export type CorpsNegociation = { readonly demandeId: string; readonly preteurId: string; readonly levier: LevierNegociation };
export type CorpsSignature = { readonly demandeId: string; readonly preteurId: string; readonly suretesChoisies: readonly string[] };

const estTexte = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 100;

export function lireCorpsNegociation(b: unknown): CorpsNegociation | null {
  const o = (b ?? {}) as Record<string, unknown>;
  if (!estTexte(o["demandeId"]) || !estTexte(o["preteurId"]) || !estLevierNegociation(o["levier"])) return null;
  return { demandeId: o["demandeId"], preteurId: o["preteurId"], levier: o["levier"] };
}

export function lireCorpsSignature(b: unknown): CorpsSignature | null {
  const o = (b ?? {}) as Record<string, unknown>;
  if (!estTexte(o["demandeId"]) || !estTexte(o["preteurId"])) return null;
  const s = o["suretesChoisies"] ?? [];
  if (!Array.isArray(s) || s.length > 10 || !s.every(estTexte)) return null;
  return { demandeId: o["demandeId"], preteurId: o["preteurId"], suretesChoisies: [...new Set(s as string[])] };
}

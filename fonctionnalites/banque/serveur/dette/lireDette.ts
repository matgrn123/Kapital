import type { SupabaseClient } from "@supabase/supabase-js";
import {
  centimes,
  estObjetPret,
  type EcheanceDette,
  type LigneComptableDette,
  type PretDette,
  type StatutPretDette,
} from "@kapital/engine";

// Chantier A (« Ma dette ») : lecture seule. Lit les prêts, leurs échéanciers, les écritures
// et la date de création ; le moteur (regles/dette) fait tous les calculs. Rien n'est écrit.

const TAILLE_PAGE = 1000;

/** Avant cette date, worlds.debut_reel est l'origine de l'horloge réelle (comme apps/web/lib/cadre). */
const LIMITE_ORIGINE_REELLE_MS = Date.UTC(2000, 0, 1);

export type DonneesDette = {
  readonly prets: readonly PretDette[];
  readonly lignes: readonly LigneComptableDette[];
  /** Création de l'entreprise, en heure du jeu (ms) ; NaN si inconnue. */
  readonly instantCreationMs: number;
  /** Instant présent, en heure du jeu (ms). */
  readonly instantMs: number;
};

type LigneLoan = {
  id: string;
  objet: string | null;
  statut: string | null;
  capital_initial_centimes: number | string;
  capital_restant_centimes: number | string;
  taux_annuel: number | string;
  duree_mois: number;
  mois_jeu_debut: number | null;
};

type LigneEcheance = {
  loan_id: string;
  numero: number;
  mois_jeu: number | null;
  mensualite_centimes: number | string;
  interets_centimes: number | string;
  amortissement_centimes: number | string;
  capital_restant_apres_centimes: number | string;
  statut: string | null;
};

type LigneLedger = {
  compte: string;
  sens: "debit" | "credit";
  montant_centimes: number | string;
  mois_jeu: number;
};

/** Montant en centimes lu en base (bigint parfois rendu en texte). */
function c(x: number | string | null | undefined): ReturnType<typeof centimes> {
  const n = Math.round(Number(x ?? 0));
  return centimes(Number.isFinite(n) ? n : 0);
}

function statutPret(brut: string | null, capitalRestant: number): StatutPretDette {
  if (brut === "actif" || brut === "solde" || brut === "defaut") return brut;
  return capitalRestant > 0 ? "actif" : "solde";
}

/**
 * Heure du jeu : l'instant réel en production ; en recette, l'outil « avancer le temps »
 * recule worlds.debut_reel et le jeu est en avance d'autant (même règle que apps/web/lib/cadre).
 */
export function instantDuJeuDette(instantReelMs: number, debutReel: string | number | null | undefined): number {
  const debut = typeof debutReel === "number" ? debutReel : debutReel ? Date.parse(debutReel) : NaN;
  if (!Number.isFinite(debut) || debut >= LIMITE_ORIGINE_REELLE_MS) return instantReelMs;
  return instantReelMs - debut;
}

/** Convertit les lignes lues en prêts du moteur (fonction pure, testée). */
export function pretsDepuisLignes(loans: readonly LigneLoan[], echeances: readonly LigneEcheance[]): PretDette[] {
  const parPret = new Map<string, EcheanceDette[]>();
  for (const e of echeances) {
    const liste = parPret.get(e.loan_id) ?? [];
    liste.push({
      numero: Number(e.numero),
      mois: e.mois_jeu === null || e.mois_jeu === undefined ? null : Number(e.mois_jeu),
      mensualite: c(e.mensualite_centimes),
      interets: c(e.interets_centimes),
      amortissement: c(e.amortissement_centimes),
      capitalRestantApres: c(e.capital_restant_apres_centimes),
      payee: e.statut === "payee",
    });
    parPret.set(e.loan_id, liste);
  }
  return loans.map((l) => {
    const capitalRestant = c(l.capital_restant_centimes);
    return {
      id: l.id,
      objet: estObjetPret(l.objet) ? l.objet : null,
      statut: statutPret(l.statut, capitalRestant),
      capitalInitial: c(l.capital_initial_centimes),
      capitalRestant,
      tauxAnnuel: Number(l.taux_annuel) || 0,
      dureeMois: Number(l.duree_mois) || 0,
      moisDebut: l.mois_jeu_debut === null || l.mois_jeu_debut === undefined ? null : Number(l.mois_jeu_debut),
      echeances: parPret.get(l.id) ?? [],
    };
  });
}

async function toutesLesPages<T>(
  lire: (debut: number, fin: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  table: string,
): Promise<T[]> {
  const toutes: T[] = [];
  for (let debut = 0; ; debut += TAILLE_PAGE) {
    const { data, error } = await lire(debut, debut + TAILLE_PAGE - 1);
    if (error) throw new Error(`${table} : ${error.message}`);
    const page = (data ?? []) as T[];
    toutes.push(...page);
    if (page.length < TAILLE_PAGE) return toutes;
  }
}

/** Lit tout ce dont l'onglet « Ma dette » a besoin, pour une entreprise. */
export async function lireDonneesDette(
  supabase: SupabaseClient,
  entrepriseId: string,
  instantReelMs: number,
): Promise<DonneesDette> {
  const [loansRes, entrepriseRes, mondeRes, lignes] = await Promise.all([
    supabase
      .from("loans")
      .select("id, objet, statut, capital_initial_centimes, capital_restant_centimes, taux_annuel, duree_mois, mois_jeu_debut")
      .eq("company_id", entrepriseId)
      .order("instant_debut", { ascending: true }),
    supabase.from("companies").select("cree_le").eq("id", entrepriseId).maybeSingle(),
    supabase.from("worlds").select("debut_reel").eq("etat", "actif").limit(1).maybeSingle(),
    toutesLesPages<LigneLedger>(
      (debut, fin) =>
        supabase
          .from("ledger_entries")
          .select("compte, sens, montant_centimes, mois_jeu")
          .eq("company_id", entrepriseId)
          .order("id", { ascending: true })
          .range(debut, fin),
      "ledger_entries",
    ),
  ]);
  if (loansRes.error) throw new Error(`loans : ${loansRes.error.message}`);
  const loans = (loansRes.data ?? []) as LigneLoan[];

  const echeances =
    loans.length === 0
      ? []
      : await toutesLesPages<LigneEcheance>(
          (debut, fin) =>
            supabase
              .from("loan_schedules")
              .select(
                "loan_id, numero, mois_jeu, mensualite_centimes, interets_centimes, amortissement_centimes, capital_restant_apres_centimes, statut",
              )
              .in(
                "loan_id",
                loans.map((l) => l.id),
              )
              .order("loan_id", { ascending: true })
              .order("numero", { ascending: true })
              .range(debut, fin),
          "loan_schedules",
        );

  const debutReel = (mondeRes.data as { debut_reel?: string | null } | null)?.debut_reel ?? null;
  const creeLe = (entrepriseRes.data as { cree_le?: string | null } | null)?.cree_le;
  const creeLeMs = creeLe ? Date.parse(creeLe) : NaN;

  return {
    prets: pretsDepuisLignes(loans, echeances),
    lignes: lignes.map((l) => ({
      compte: String(l.compte),
      sens: l.sens,
      montant: Number(l.montant_centimes),
      mois: Number(l.mois_jeu),
    })),
    instantCreationMs: Number.isFinite(creeLeMs) ? instantDuJeuDette(creeLeMs, debutReel) : NaN,
    instantMs: instantDuJeuDette(instantReelMs, debutReel),
  };
}

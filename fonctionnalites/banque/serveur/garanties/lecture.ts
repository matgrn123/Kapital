import type { SupabaseClient } from "@supabase/supabase-js";
import { chargerParametresV1 } from "@kapital/content";
import {
  ajouterComptes,
  centimes,
  COMPTES_APPEL_SURETES,
  enregistrer,
  grandLivreVide,
  lireCovenantsStockes,
  lireSuretesStockees,
  mesuresCovenantsDepuisGrandLivre,
  moisJeu,
  PLAN_COMPTABLE_V1,
  reglesCovenantsDepuis,
  valeursPourSuretes,
  verifierCovenants,
  type Compte,
  type ConsequenceCovenants,
  type ConstatCovenant,
  type Covenant,
  type GrandLivre,
  type LigneEcriture,
  type MesuresCovenants,
  type ObjetPret,
  type ReglesCovenants,
  type SureteExigee,
  type TypeSurete,
  type ValeursGageables,
} from "@kapital/engine";
import {
  chargerLignesGrandLivreSupabase,
  type LigneLedger,
} from "../../../autres/tableau-de-bord/serveur/indicateurs.js";
import { StockageSupabase } from "../../../../noyau/serveur/avance/stockageSupabase.js";

// Chantier D : lecture seule de l'onglet « Garanties ». Les sûretés et covenants de chaque prêt
// viennent de loans.suretes et loans.covenants (migration 0048, chantier C) : tant que ces
// colonnes n'existent pas, ils sont vides. L'historique des constats et des appels vient de la
// migration 0049 ; si elle n'est pas encore appliquée, il est vide aussi.

export type PretGaranti = {
  readonly id: string;
  readonly objet: ObjetPret;
  readonly statut: string;
  readonly capitalInitial: number;
  readonly capitalRestant: number;
  readonly tauxAnnuel: number;
  readonly dureeMois: number;
  /** Nom ou identifiant du prêteur, si le chantier C l'enregistre. */
  readonly preteur: string | null;
  readonly suretes: readonly SureteExigee[];
  readonly covenants: readonly Covenant[];
  /** Vérification des covenants avec les chiffres d'aujourd'hui. */
  readonly constats: readonly ConstatCovenant[];
  /** Dernière suite donnée par le prêteur en fin de mois (table loan_covenant_constats). */
  readonly suite: { readonly mois: number; readonly manquementsConsecutifs: number; readonly consequence: ConsequenceCovenants } | null;
};

export type AppelLu = {
  readonly loanId: string;
  readonly mois: number;
  readonly type: TypeSurete;
  readonly montantImpute: number;
  readonly perte: number;
  readonly message: string;
};

export type LectureGaranties = {
  readonly prets: readonly PretGaranti[];
  readonly valeurs: ValeursGageables;
  readonly mesures: MesuresCovenants;
  /** Faux tant qu'aucun mois n'est clos : l'EBE ne peut pas encore être mesuré. */
  readonly ebeMesurable: boolean;
  readonly appels: readonly AppelLu[];
  readonly reglesCovenants: ReglesCovenants;
};

/**
 * Grand livre complet pour mesurer les covenants. Un compte absent du plan V1 (ajouté par une
 * autre fonctionnalité) est ajouté avec le type de sa classe, plutôt que de faire échouer la page.
 */
export function grandLivrePourGaranties(lignes: readonly LigneLedger[]): GrandLivre {
  let gl = ajouterComptes(grandLivreVide(), PLAN_COMPTABLE_V1);
  for (const c of COMPTES_APPEL_SURETES) if (!(c.numero in gl.comptes)) gl = ajouterComptes(gl, [c]);
  const parEcriture = new Map<string, { mois: number; libelle: string; lignes: LigneEcriture[] }>();
  for (const l of lignes) {
    if (!(l.compte in gl.comptes)) gl = ajouterComptes(gl, [compteParClasse(l.compte)]);
    let e = parEcriture.get(l.ecriture_id);
    if (!e) {
      e = { mois: Number(l.mois_jeu), libelle: l.libelle, lignes: [] };
      parEcriture.set(l.ecriture_id, e);
    }
    e.lignes.push({ compte: l.compte, sens: l.sens, montant: centimes(Number(l.montant_centimes)) });
  }
  for (const [id, e] of parEcriture) gl = enregistrer(gl, { id, mois: moisJeu(e.mois), libelle: e.libelle, lignes: e.lignes });
  return gl;
}

function compteParClasse(numero: string): Compte {
  const classe = numero.charAt(0);
  const type = classe === "6" ? "charges" : classe === "7" ? "produits" : classe === "1" || numero.startsWith("28") ? "passif" : "actif";
  return { numero, libelle: `Compte ${numero}`, type };
}

type LignePret = Record<string, unknown>;

export async function lireGaranties(
  supabaseAdmin: SupabaseClient,
  p: { readonly companyId: string; readonly moisCourant: number },
): Promise<LectureGaranties> {
  const reglesCovenants = reglesCovenantsDepuis(chargerParametresV1());
  const [pretsR, etat, lignes, constatsR, appelsR] = await Promise.all([
    // « * » : les colonnes suretes / covenants / preteur_id n'existent qu'après la migration 0048.
    supabaseAdmin.from("loans").select("*").eq("company_id", p.companyId).neq("statut", "solde").order("cree_le"),
    new StockageSupabase(supabaseAdmin).chargerEtat(p.companyId, p.moisCourant),
    chargerLignesGrandLivreSupabase(supabaseAdmin, p.companyId),
    supabaseAdmin
      .from("loan_covenant_constats")
      .select("loan_id, mois_jeu, manquements_consecutifs, consequence")
      .eq("company_id", p.companyId)
      .order("mois_jeu", { ascending: false })
      .limit(200),
    supabaseAdmin
      .from("loan_suretes_appels")
      .select("loan_id, mois_jeu, type, montant_impute_centimes, perte_centimes, message")
      .eq("company_id", p.companyId)
      .order("mois_jeu", { ascending: false })
      .limit(50),
  ]);
  if (pretsR.error) throw new Error(`loans : ${pretsR.error.message}`);

  const gl = grandLivrePourGaranties(lignes);
  const ebeMesurable = lignes.some((l) => Number(l.mois_jeu) < p.moisCourant);
  // EBE sur les mois clos ; dette, fonds propres et trésorerie au jour près.
  const mesures = mesuresCovenantsDepuisGrandLivre(gl, p.moisCourant - 1, reglesCovenants);

  // Table absente (0049 pas encore appliquée) : pas d'historique, sans erreur.
  const constatsLus = (constatsR.error ? [] : (constatsR.data ?? [])) as Array<{
    loan_id: string;
    mois_jeu: number;
    manquements_consecutifs: number;
    consequence: ConsequenceCovenants;
  }>;
  const appels: AppelLu[] = ((appelsR.error ? [] : (appelsR.data ?? [])) as Array<Record<string, unknown>>).map((a) => ({
    loanId: String(a.loan_id),
    mois: Number(a.mois_jeu),
    type: a.type as TypeSurete,
    montantImpute: Number(a.montant_impute_centimes ?? 0),
    perte: Number(a.perte_centimes ?? 0),
    message: String(a.message ?? ""),
  }));

  const prets: PretGaranti[] = ((pretsR.data ?? []) as LignePret[]).map((l) => {
    const id = String(l.id);
    const covenants = lireCovenantsStockes(l.covenants);
    const dernier = constatsLus.find((c) => c.loan_id === id);
    return {
      id,
      objet: (l.objet as ObjetPret | undefined) ?? "tresorerie",
      statut: String(l.statut ?? "actif"),
      capitalInitial: Number(l.capital_initial_centimes ?? 0),
      capitalRestant: Number(l.capital_restant_centimes ?? 0),
      tauxAnnuel: Number(l.taux_annuel ?? 0),
      dureeMois: Number(l.duree_mois ?? 0),
      preteur: typeof l.preteur_id === "string" ? l.preteur_id : null,
      suretes: lireSuretesStockees(l.suretes),
      covenants,
      constats: verifierCovenants(covenants, mesures, reglesCovenants),
      suite: dernier
        ? { mois: dernier.mois_jeu, manquementsConsecutifs: dernier.manquements_consecutifs, consequence: dernier.consequence }
        : null,
    };
  });

  return {
    prets,
    valeurs: valeursPourSuretes(etat.entreprise, p.moisCourant),
    mesures,
    ebeMesurable,
    appels,
    reglesCovenants,
  };
}

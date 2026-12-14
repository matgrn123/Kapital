import { debutDuMoisMs, estMoisCalendaire, moisDeLInstantMs } from "../../../../noyau/regles/moteur/temps.js";
import type { ReglesDette } from "./parametres.js";
import {
  calendrierEcheancesDette,
  etatPretDette,
  type EtatPretDette,
  type MoisCalendrierDette,
  type PretDette,
} from "./prets.js";
import {
  activiteAnnualiseeDette,
  agregatsComptablesDette,
  periodeActiviteDette,
  syntheseDette,
  type ActiviteAnnuelleDette,
  type AgregatsComptablesDette,
  type LigneComptableDette,
  type PeriodeActiviteDette,
  type SyntheseDette,
} from "./synthese.js";

// Chantier A (« Ma dette ») : tout ce que l'onglet affiche, calculé en une fois à partir
// des données lues (prêts, écritures, date de création). Fonction pure.

export type EntreesTableauDette = {
  readonly prets: readonly PretDette[];
  readonly lignes: readonly LigneComptableDette[];
  /** Création de l'entreprise, en heure du jeu (ms). */
  readonly instantCreationMs: number;
  readonly moisCourant: number;
  /** Instant présent, en heure du jeu (ms). */
  readonly instantMs: number;
  /** Nombre de mois à venir montrés dans le calendrier (les retards s'y ajoutent). */
  readonly nbMoisCalendrier: number;
};

export type TableauDeBordDette = {
  readonly synthese: SyntheseDette;
  /** Prêts en cours, du plus gros capital restant au plus petit. */
  readonly enCours: readonly EtatPretDette[];
  /** Prêts remboursés. */
  readonly soldes: readonly EtatPretDette[];
  readonly calendrier: readonly MoisCalendrierDette[];
  readonly agregats: AgregatsComptablesDette;
  readonly periode: PeriodeActiviteDette;
  /** null tant que l'historique est trop court pour annualiser. */
  readonly activiteAnnuelle: ActiviteAnnuelleDette | null;
};

/**
 * Mois de création : celui de la date de création, ou celui de la première écriture s'il
 * est plus ancien (données d'avant l'horloge réelle) ; on part alors du début de ce mois.
 */
function creation(e: EntreesTableauDette, premierMoisLignes: number | null): { mois: number; instantMs: number } {
  const calendaire = estMoisCalendaire(e.moisCourant) && Number.isFinite(e.instantCreationMs) && e.instantCreationMs > 0;
  const moisDate = calendaire ? (moisDeLInstantMs(e.instantCreationMs) as number) : null;
  const candidats = [moisDate, premierMoisLignes].filter((m): m is number => m !== null);
  if (candidats.length === 0) return { mois: e.moisCourant, instantMs: e.instantMs };
  const mois = Math.min(...candidats);
  if (mois === moisDate) return { mois, instantMs: e.instantCreationMs };
  return { mois, instantMs: estMoisCalendaire(mois) ? debutDuMoisMs(mois) : e.instantCreationMs };
}

export function tableauDeBordDette(e: EntreesTableauDette, regles: ReglesDette): TableauDeBordDette {
  const etats = e.prets.map((p) => etatPretDette(p, e.moisCourant));
  const premierMois = agregatsComptablesDette(e.lignes, e.moisCourant).premierMois;
  const c = creation(e, premierMois);
  const periode = periodeActiviteDette({
    moisCreation: c.mois,
    instantCreationMs: c.instantMs,
    moisCourant: e.moisCourant,
    instantMs: e.instantMs,
  });
  const agregats = agregatsComptablesDette(e.lignes, periode.debutFenetre);
  const activiteAnnuelle = activiteAnnualiseeDette(
    {
      chiffreAffaires: agregats.chiffreAffaires,
      resultatExploitation: agregats.resultatExploitation,
      dureeMois: periode.dureeMois,
    },
    regles,
  );
  const synthese = syntheseDette(
    { etats, fondsPropres: agregats.fondsPropres, activiteAnnuelle, moisCourant: e.moisCourant },
    regles,
  );
  const enCours = etats
    .filter((s) => s.enCours)
    .sort((a, b) => b.pret.capitalRestant - a.pret.capitalRestant || a.pret.id.localeCompare(b.pret.id));
  return {
    synthese,
    enCours,
    soldes: etats.filter((s) => !s.enCours),
    calendrier: calendrierEcheancesDette(enCours, e.moisCourant, e.nbMoisCalendrier),
    agregats,
    periode,
    activiteAnnuelle,
  };
}

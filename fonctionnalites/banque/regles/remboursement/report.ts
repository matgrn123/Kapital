import type { EcritureComptable } from "../../../../noyau/regles/comptabilite/types.js";
import type { Pret, StatutEntreprise } from "../../../../noyau/regles/types/entreprise.js";
import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import { centimes, moisJeu, type Centimes } from "../../../../noyau/regles/types/primitifs.js";
import type { NoteRisque } from "../types.js";
import { decalerEcheance } from "./decalage.js";
import { pretActif, prochaineEcheance, sommeLignes, type ModificationEcheancier } from "./echeancier.js";
import type { ReglesRemboursement } from "./parametres.js";

// Chantier B : demande de report de l'échéance du mois. Le prêteur accepte ou refuse, avec la
// raison et ce qu'il faudrait changer. Accordé, le report coûte des frais de dossier et les
// intérêts du mois, capitalisés (intérêts intercalaires).

export type SituationReport = {
  readonly mois: number;
  readonly statutEntreprise: StatutEntreprise;
  /** Note de risque (chantier C). Absente : le critère de note n'est pas appliqué. */
  readonly note?: NoteRisque;
};

export type CodeRefusReport =
  | "pret_inactif"
  | "pas_d_echeance_ce_mois"
  | "historique_insuffisant"
  | "trop_de_reports"
  | "incidents"
  | "entreprise_en_difficulte"
  | "note_insuffisante";

export type DecisionReport =
  | {
      readonly ok: true;
      /** Numéro de l'échéance reportée (loan_schedules). */
      readonly numeroReporte: number;
      readonly montantReporte: Centimes;
      readonly interetsCapitalises: Centimes;
      readonly frais: Centimes;
      /** Intérêts payés en plus sur toute la durée restante (intérêts capitalisés compris). */
      readonly surcoutInterets: Centimes;
      /** Frais + surcoût d'intérêts : ce que le report coûte au total. */
      readonly coutTotal: Centimes;
      readonly mensualiteAvant: Centimes;
      readonly mensualiteApres: Centimes;
      readonly finAvant: number;
      readonly finApres: number;
      readonly reportsRestants: number;
      readonly pretApres: Pret;
      readonly ecriture: EcritureComptable;
      readonly echeancier: ModificationEcheancier;
    }
  | {
      readonly ok: false;
      readonly code: CodeRefusReport;
      readonly message: string;
      readonly conseil?: string;
    };

const refus = (code: CodeRefusReport, message: string, conseil?: string): DecisionReport => ({
  ok: false,
  code,
  message,
  ...(conseil ? { conseil } : {}),
});

export function evaluerReport(p: Pret, s: SituationReport, regles: ReglesRemboursement): DecisionReport {
  const r = regles.report;
  if (!pretActif(p)) return refus("pret_inactif", "Ce prêt n'a plus d'échéance à reporter.");
  const ligne = prochaineEcheance(p, s.mois);
  if (!ligne || ligne.mois !== s.mois) {
    return refus(
      "pas_d_echeance_ce_mois",
      "Aucune échéance n'est due à la fin de ce mois sur ce prêt (prêt signé ce mois-ci, ou échéance déjà reportée).",
      "Reviens le mois prochain si ta trésorerie reste tendue.",
    );
  }
  const passees = ligne.numero - 1;
  if (passees < r.echeancesPasseesMin) {
    return refus(
      "historique_insuffisant",
      `La banque accorde un report après ${r.echeancesPasseesMin} échéances honorées ; ce prêt n'en a que ${passees}.`,
      "Paie tes premières échéances à l'heure : c'est ce qui crée la confiance.",
    );
  }
  const reports = p.reportsAccordes ?? 0;
  if (reports >= r.maxParPret) {
    return refus(
      "trop_de_reports",
      `Tu as déjà obtenu ${reports} report${reports > 1 ? "s" : ""} sur ce prêt : c'est le maximum prévu au contrat.`,
      "Pour soulager ta trésorerie, réduis tes dépenses ou rembourse une partie du prêt pour baisser la mensualité.",
    );
  }
  const incidents = p.incidents ?? 0;
  if (incidents > r.incidentsMax) {
    return refus(
      "incidents",
      `Ce prêt a ${incidents} impayés en cours : la banque ne négocie plus de délai.`,
      "Paie les prochaines échéances à l'heure pour effacer les impayés.",
    );
  }
  if (s.statutEntreprise === "en_difficulte") {
    return refus(
      "entreprise_en_difficulte",
      "Ton entreprise est « en difficulté » (découvert depuis plusieurs mois) : la banque ne prend plus de risque.",
      "Repasse au-dessus de zéro en trésorerie à une fin de mois pour retrouver sa confiance.",
    );
  }
  if (s.note && s.note.score < r.scoreNoteMin) {
    return refus(
      "note_insuffisante",
      `Ta note de risque (${s.note.lettre}, ${Math.round(s.note.score)} sur 100) est trop faible : il faut au moins ${r.scoreNoteMin} pour obtenir un report.`,
      "Améliore ta rentabilité ou réduis ton endettement.",
    );
  }

  const d = decalerEcheance(p, ligne);
  const surcout = centimes(Math.max(0, sommeLignes(d.lignesApres, "montant") - sommeLignes(d.lignesAvant, "montant")));
  const versionApres = (p.version ?? 0) + 1;
  const pretApres: Pret = {
    ...p,
    capitalRestant: d.capitalApres,
    echeancierEnCours: d.base,
    reportsAccordes: reports + 1,
    version: versionApres,
  };
  const ecriture: EcritureComptable = {
    id: `pret_report_${p.id}_${s.mois}`,
    mois: moisJeu(s.mois),
    libelle: `Report de l'échéance n°${ligne.numero} (intérêts capitalisés et frais)`,
    lignes: [
      ...(d.interetsCapitalises > 0
        ? [
            { compte: "661", sens: "debit" as const, montant: d.interetsCapitalises },
            { compte: "164", sens: "credit" as const, montant: d.interetsCapitalises },
          ]
        : []),
      ...(r.frais > 0
        ? [
            { compte: "627", sens: "debit" as const, montant: r.frais },
            { compte: "512", sens: "credit" as const, montant: r.frais },
          ]
        : []),
    ],
  };
  return {
    ok: true,
    numeroReporte: ligne.numero,
    montantReporte: ligne.montant,
    interetsCapitalises: d.interetsCapitalises,
    frais: r.frais,
    surcoutInterets: surcout,
    coutTotal: centimes(surcout + r.frais),
    mensualiteAvant: ligne.montant,
    mensualiteApres: d.lignesApres[0]?.montant ?? centimes(0),
    finAvant: d.lignesAvant[d.lignesAvant.length - 1]!.mois,
    finApres: d.lignesApres[d.lignesApres.length - 1]?.mois ?? s.mois,
    reportsRestants: r.maxParPret - reports - 1,
    pretApres,
    ecriture,
    echeancier: {
      pretId: p.id,
      depuisNumero: ligne.numero + 1,
      numeroMarque: ligne.numero,
      statutMarque: "reportee",
      lignes: d.lignesApres,
    },
  };
}

/** Phrase courte qui résume un refus de report, pour le journal ou l'interface. */
export function resumeReport(d: DecisionReport): string {
  if (!d.ok) return d.message;
  return `Report accordé : l'échéance n°${d.numeroReporte} (${eurosTexte(d.montantReporte)}) est décalée d'un mois, pour un coût total de ${eurosTexte(d.coutTotal)}.`;
}

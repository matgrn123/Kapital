import {
  echeancierJson,
  etatPretJson,
  type DecisionReport,
  type EcritureComptable,
  type Pret,
  type SimulationAnticipe,
} from "@kapital/engine";

// Chantier B : charge utile de la fonction SQL appliquer_operation_pret (migration 0047),
// construite à partir de ce que le moteur a calculé. Aucune règle ici : on met en forme.

export type OperationPretJson = {
  readonly type: "remboursement_anticipe" | "report";
  readonly sortie_tresorerie: number;
  readonly ecriture: {
    readonly id: string;
    readonly mois_jeu: number;
    readonly libelle: string;
    readonly lignes: readonly { readonly compte: string; readonly sens: "debit" | "credit"; readonly montant: number }[];
  } | null;
  readonly pret: ReturnType<typeof etatPretJson>;
  readonly echeancier: ReturnType<typeof echeancierJson>;
  readonly evenement: {
    readonly cle: string;
    readonly type: "remboursement_anticipe" | "report";
    readonly mois_jeu: number;
    readonly detail: { readonly [cle: string]: number | string | boolean | null };
  };
};

function ecritureJson(e: EcritureComptable): OperationPretJson["ecriture"] {
  if (e.lignes.length === 0) return null;
  return {
    id: e.id,
    mois_jeu: e.mois,
    libelle: e.libelle,
    lignes: e.lignes.map((l) => ({ compte: l.compte, sens: l.sens, montant: l.montant })),
  };
}

export function operationAnticipe(
  s: Extract<SimulationAnticipe, { ok: true }>,
  mois: number,
): OperationPretJson {
  return {
    type: "remboursement_anticipe",
    sortie_tresorerie: s.sortieTresorerie,
    ecriture: ecritureJson(s.ecriture),
    pret: etatPretJson(s.pretApres),
    echeancier: echeancierJson(s.echeancier),
    evenement: {
      cle: `pret_anticipe_${s.pretApres.id}_v${s.pretApres.version ?? 1}`,
      type: "remboursement_anticipe",
      mois_jeu: mois,
      detail: {
        montant: s.montant,
        total: s.total,
        mode: s.mode,
        indemnite: s.indemnite,
        economieInterets: s.economieInterets,
        gainNet: s.gainNet,
        mensualiteApres: s.mensualiteApres,
        echeancesRestantesApres: s.echeancesRestantesApres,
      },
    },
  };
}

export function operationReport(d: Extract<DecisionReport, { ok: true }>, mois: number): OperationPretJson {
  return {
    type: "report",
    sortie_tresorerie: d.frais,
    ecriture: ecritureJson(d.ecriture),
    pret: etatPretJson(d.pretApres),
    echeancier: echeancierJson(d.echeancier),
    evenement: {
      cle: `pret_report_${d.pretApres.id}_${mois}`,
      type: "report",
      mois_jeu: mois,
      detail: {
        numero: d.numeroReporte,
        montantReporte: d.montantReporte,
        interetsCapitalises: d.interetsCapitalises,
        frais: d.frais,
        coutTotal: d.coutTotal,
        mensualiteApres: d.mensualiteApres,
      },
    },
  };
}

/** Arguments de l'appel rpc("appliquer_operation_pret", …). */
export function argumentsOperation(companyId: string, avant: Pret, operation: OperationPretJson) {
  return {
    p_company_id: companyId,
    p_loan_id: avant.id as string,
    p_version_attendue: avant.version ?? 0,
    p_capital_avant: avant.capitalRestant,
    p_operation: operation,
  };
}

/** Message lisible pour une erreur de la fonction SQL (codes KP de la migration 0047). */
export function messageErreurOperation(error: { code?: string | null; message: string }): {
  status: number;
  error: string;
  code: string;
} {
  if (error.code === "PGRST202") {
    return {
      status: 503,
      error: "Cette opération n'est pas encore disponible sur le serveur (migration 0047 à appliquer).",
      code: "indisponible",
    };
  }
  if (error.code === "KP409" || /pret_modifie/.test(error.message)) {
    return {
      status: 409,
      error: "Ton prêt vient de changer (échéance de fin de mois ou autre opération). Recharge la page et recommence.",
      code: "pret_modifie",
    };
  }
  if (/tresorerie_insuffisante/.test(error.message)) {
    return { status: 400, error: "Ta trésorerie ne suffit plus pour ce remboursement.", code: "tresorerie_insuffisante" };
  }
  if (/pret_inactif/.test(error.message)) {
    return { status: 400, error: "Ce prêt est déjà soldé ou en défaut.", code: "pret_inactif" };
  }
  return { status: 500, error: `Enregistrement impossible : ${error.message}`, code: "erreur_serveur" };
}

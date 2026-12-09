import type { EcritureComptable } from "../../../../noyau/regles/comptabilite/types.js";
import type { ObjetPret, Pret } from "../../../../noyau/regles/types/entreprise.js";
import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import { centimes, type Centimes, type MoisJeu } from "../../../../noyau/regles/types/primitifs.js";
import type { Explication } from "../../../../noyau/regles/types/resultatMois.js";
import { decalerEcheance } from "./decalage.js";
import { echeanceDuMois, pretActif, interetsDuMois, type ModificationEcheancier } from "./echeancier.js";
import type { ReglesRemboursement } from "./parametres.js";

// Chantier B : les prêts à la clôture du mois. Chaque échéance due est payée tant que la
// trésorerie reste au-dessus du découvert autorisé ; sinon elle est impayée (incident) :
// intérêts capitalisés, échéancier décalé d'un mois, pénalité de retard. Au N-ième impayé en
// cours, le prêteur prononce la déchéance du terme et prélève tout ce qui reste dû.

export type TypeEvenementPret =
  | "remboursement_anticipe"
  | "report"
  | "impaye"
  | "incident_efface"
  | "decheance"
  // Fusion B + D : covenant manqué (avertissement) et sûretés appelées après une déchéance.
  | "covenant_avertissement"
  | "suretes_appelees";

/** Événement de la vie d'un prêt (table evenements_prets, migration 0047). */
export type EvenementPret = {
  /** Clé d'idempotence, unique par société. */
  readonly cle: string;
  readonly pretId: string;
  readonly type: TypeEvenementPret;
  readonly mois: number;
  readonly detail: { readonly [cle: string]: number | string | boolean | null };
};

export type IncidentPret = {
  readonly pretId: string;
  readonly objet: ObjetPret;
  readonly numero: number;
  readonly montantEcheance: Centimes;
  readonly interetsCapitalises: Centimes;
  readonly penalite: Centimes;
  /** Impayés en cours après celui-ci. */
  readonly incidentsApres: number;
  /** Impayés encore possibles avant la déchéance du terme (0 : déchéance prononcée). */
  readonly avantDecheance: number;
};

/**
 * Prêt déchu : tout est exigible. Le prêteur a pris ce qu'il y avait sur le compte (512, jamais
 * sous zéro) ; le reste dû est au 164 et l'appel des sûretés (chantier D) vient le réduire.
 */
export type PretDechu = {
  readonly pretId: string;
  readonly objet: ObjetPret;
  readonly mois: MoisJeu;
  /** Pourquoi : trop d'impayés (chantier B) ou covenant manqué (chantier D). */
  readonly motif: MotifDecheance;
  readonly capitalExigible: Centimes;
  readonly interets: Centimes;
  readonly indemnite: Centimes;
  readonly totalExige: Centimes;
  /** Prélevé sur le compte (512), sans jamais le faire passer sous zéro. */
  readonly preleve: Centimes;
  /** Créance du prêteur après le prélèvement (au 164), avant l'appel des sûretés. */
  readonly resteDu: Centimes;
  /** Ce qui reste dû après l'appel des sûretés (chantier D) ; absent tant qu'il n'a pas eu lieu. */
  readonly resteDuApresSuretes?: Centimes;
};

export type MotifDecheance = "impayes" | "covenants";

export type BilanPretsMois = {
  readonly echeancesPayees: readonly { readonly pretId: string; readonly numero: number }[];
  readonly incidents: readonly IncidentPret[];
  readonly pretsDechus: readonly PretDechu[];
  readonly echeanciersModifies: readonly ModificationEcheancier[];
  readonly evenements: readonly EvenementPret[];
};

export type ResultatPretsFinDeMois = BilanPretsMois & {
  readonly prets: readonly Pret[];
  readonly ecritures: readonly EcritureComptable[];
  readonly explications: readonly Explication[];
};

export function traiterPretsFinDeMois(e: {
  readonly prets: readonly Pret[];
  /** Trésorerie juste avant le paiement des échéances (compte 512). */
  readonly tresorerie: number;
  readonly mois: MoisJeu;
  readonly regles: ReglesRemboursement;
}): ResultatPretsFinDeMois {
  const r = e.regles.incident;
  const mois = e.mois;
  let tresorerie = e.tresorerie;
  const prets: Pret[] = [];
  const ecritures: EcritureComptable[] = [];
  const explications: Explication[] = [];
  const echeancesPayees: { pretId: string; numero: number }[] = [];
  const incidents: IncidentPret[] = [];
  const pretsDechus: PretDechu[] = [];
  const echeanciersModifies: ModificationEcheancier[] = [];
  const evenements: EvenementPret[] = [];

  for (const pret of e.prets) {
    const ligne = pretActif(pret) ? echeanceDuMois(pret, mois) : null;
    if (!ligne) {
      prets.push(pret);
      continue;
    }
    const id = pret.id as string;

    // Payée : la trésorerie reste au-dessus du découvert autorisé.
    if (tresorerie - ligne.montant >= -r.decouvertAutorise) {
      ecritures.push({
        id: `echeance_${mois}_${id}`,
        mois,
        libelle: `Échéance prêt n°${ligne.numero}`,
        lignes: [
          { compte: "164", sens: "debit", montant: ligne.amortissement },
          { compte: "661", sens: "debit", montant: ligne.interets },
          { compte: "512", sens: "credit", montant: ligne.montant },
        ],
      });
      tresorerie -= ligne.montant;
      echeancesPayees.push({ pretId: id, numero: ligne.numero });
      let incidentsEnCours = pret.incidents ?? 0;
      let aLHeure = (pret.echeancesALHeure ?? 0) + 1;
      if (incidentsEnCours > 0 && aLHeure >= r.echeancesPourEffacer) {
        incidentsEnCours -= 1;
        aLHeure = 0;
        evenements.push({
          cle: `pret_incident_efface_${mois}_${id}`,
          pretId: id,
          type: "incident_efface",
          mois,
          detail: { incidentsApres: incidentsEnCours },
        });
      }
      prets.push({
        ...pret,
        capitalRestant: ligne.capitalRestantApres,
        ...(pret.incidents !== undefined || incidentsEnCours > 0 ? { incidents: incidentsEnCours } : {}),
        ...(pret.echeancesALHeure !== undefined || (pret.incidents ?? 0) > 0 ? { echeancesALHeure: aLHeure } : {}),
      });
      continue;
    }

    const incidentsApres = (pret.incidents ?? 0) + 1;

    // Déchéance du terme (fusion B + D) : le prêteur exige tout et prend ce qu'il y a en caisse.
    if (incidentsApres >= r.nombreAvantDecheance) {
      const d = prononcerDecheance(
        { ...pret, incidents: incidentsApres, echeancesALHeure: 0 },
        {
          mois,
          tresorerie,
          interets: interetsDuMois(pret.capitalRestant, pret.tauxAnnuel),
          motif: "impayes",
          numero: ligne.numero,
        },
        e.regles,
      );
      ecritures.push(...d.ecritures);
      tresorerie = d.tresorerieApres;
      pretsDechus.push(d.dechu);
      incidents.push({
        pretId: id,
        objet: pret.objet,
        numero: ligne.numero,
        montantEcheance: ligne.montant,
        interetsCapitalises: centimes(0),
        penalite: centimes(0),
        incidentsApres,
        avantDecheance: 0,
      });
      evenements.push(d.evenement);
      explications.push(d.explication);
      prets.push(d.pret);
      continue;
    }

    // Impayé : échéance décalée d'un mois, intérêts capitalisés, pénalité prélevée.
    const d = decalerEcheance(pret, ligne);
    const penalite = centimes(Math.round(ligne.montant * r.penaliteTaux));
    const lignes = [
      ...(d.interetsCapitalises > 0
        ? [
            { compte: "661", sens: "debit" as const, montant: d.interetsCapitalises },
            { compte: "164", sens: "credit" as const, montant: d.interetsCapitalises },
          ]
        : []),
      ...(penalite > 0
        ? [
            { compte: "668", sens: "debit" as const, montant: penalite },
            { compte: "512", sens: "credit" as const, montant: penalite },
          ]
        : []),
    ];
    if (lignes.length > 0) {
      ecritures.push({
        id: `pret_impaye_${mois}_${id}`,
        mois,
        libelle: `Échéance prêt n°${ligne.numero} impayée : intérêts capitalisés et pénalité de retard`,
        lignes,
      });
    }
    tresorerie -= penalite;
    const avantDecheance = r.nombreAvantDecheance - incidentsApres;
    incidents.push({
      pretId: id,
      objet: pret.objet,
      numero: ligne.numero,
      montantEcheance: ligne.montant,
      interetsCapitalises: d.interetsCapitalises,
      penalite,
      incidentsApres,
      avantDecheance,
    });
    echeanciersModifies.push({
      pretId: id,
      depuisNumero: ligne.numero + 1,
      numeroMarque: ligne.numero,
      statutMarque: "impayee",
      lignes: d.lignesApres,
    });
    evenements.push({
      cle: `pret_impaye_${mois}_${id}`,
      pretId: id,
      type: "impaye",
      mois,
      detail: {
        numero: ligne.numero,
        montantEcheance: ligne.montant,
        interetsCapitalises: d.interetsCapitalises,
        penalite,
        incidentsApres,
        avantDecheance,
      },
    });
    explications.push({
      cle: "pret_impaye",
      message: `Échéance de prêt impayée (${eurosTexte(ligne.montant)}) : ta trésorerie aurait dépassé le découvert autorisé de ${eurosTexte(r.decouvertAutorise)}. Pénalité ${eurosTexte(penalite)} ; encore ${avantDecheance} impayé${avantDecheance > 1 ? "s" : ""} et la banque exige tout.`,
    });
    prets.push({
      ...pret,
      capitalRestant: d.capitalApres,
      echeancierEnCours: d.base,
      incidents: incidentsApres,
      echeancesALHeure: 0,
    });
  }

  return {
    prets,
    ecritures,
    explications,
    echeancesPayees,
    incidents,
    pretsDechus,
    echeanciersModifies,
    evenements,
  };
}

/** Impayés en cours, tous prêts confondus (pour la note de risque du chantier C). */
export function incidentsEnCours(prets: readonly Pret[]): number {
  return prets.reduce((s, p) => s + (pretActif(p) ? (p.incidents ?? 0) : 0), 0);
}

/**
 * Déchéance du terme (fusion B + D, decisions/B-remboursement.md « Fusion »). Le prêteur exige le
 * capital restant, les intérêts du mois et l'indemnité de déchéance :
 * - intérêts (661) et indemnité (668) sont des charges, ajoutées à la créance du prêteur (164) ;
 * - il prélève ce qui est disponible sur le compte, sans le faire passer sous zéro (164 / 512) ;
 * - le reste dû reste au 164 : l'appel des sûretés (chantier D) viendra le réduire.
 */
export function prononcerDecheance(
  pret: Pret,
  c: {
    readonly mois: MoisJeu;
    /** Trésorerie au moment de la déchéance (512). */
    readonly tresorerie: number;
    /** Intérêts du mois encore dus (0 si l'échéance du mois a déjà été traitée). */
    readonly interets: Centimes;
    readonly motif: MotifDecheance;
    /** Numéro de l'échéance impayée qui déclenche la déchéance, s'il y en a une. */
    readonly numero: number | null;
  },
  regles: ReglesRemboursement,
): {
  readonly pret: Pret;
  readonly ecritures: readonly EcritureComptable[];
  readonly dechu: PretDechu;
  readonly evenement: EvenementPret;
  readonly explication: Explication;
  readonly tresorerieApres: number;
} {
  const id = pret.id as string;
  const mois = c.mois;
  const interets = centimes(Math.max(0, c.interets));
  const indemnite = centimes(Math.round(pret.capitalRestant * regles.incident.indemniteDecheanceTaux));
  const total = centimes(pret.capitalRestant + interets + indemnite);
  const preleve = centimes(Math.min(total, Math.max(0, Math.trunc(c.tresorerie))));
  const resteDu = centimes(total - preleve);
  const ecritures: EcritureComptable[] = [];
  if (interets + indemnite > 0) {
    ecritures.push({
      id: `pret_decheance_${mois}_${id}`,
      mois,
      libelle: "Déchéance du terme : intérêts du mois et indemnité exigés",
      lignes: [
        ...(interets > 0 ? [{ compte: "661", sens: "debit" as const, montant: interets }] : []),
        ...(indemnite > 0 ? [{ compte: "668", sens: "debit" as const, montant: indemnite }] : []),
        { compte: "164", sens: "credit", montant: centimes(interets + indemnite) },
      ],
    });
  }
  if (preleve > 0) {
    ecritures.push({
      id: `pret_prelevement_${mois}_${id}`,
      mois,
      libelle: "Déchéance du terme : le prêteur prélève ce qu'il y a sur le compte",
      lignes: [
        { compte: "164", sens: "debit", montant: preleve },
        { compte: "512", sens: "credit", montant: preleve },
      ],
    });
  }
  const dechu: PretDechu = {
    pretId: id,
    objet: pret.objet,
    mois,
    motif: c.motif,
    capitalExigible: pret.capitalRestant,
    interets,
    indemnite,
    totalExige: total,
    preleve,
    resteDu,
  };
  const cause =
    c.motif === "impayes"
      ? `après ${pret.incidents ?? regles.incident.nombreAvantDecheance} échéances impayées`
      : "après deux mois de suite sans respecter un engagement du contrat (covenant)";
  return {
    pret: { ...pret, capitalRestant: resteDu, dechuAuMois: mois, montantExige: total },
    ecritures,
    dechu,
    evenement: {
      cle: `pret_decheance_${mois}_${id}`,
      pretId: id,
      type: "decheance",
      mois,
      detail: {
        motif: c.motif,
        numero: c.numero,
        capital: pret.capitalRestant,
        interets,
        indemnite,
        total,
        preleve,
        resteDu,
      },
    },
    explication: {
      cle: "pret_decheance",
      message: `Déchéance du terme ${cause} : le prêteur exige ${eurosTexte(total)} (capital ${eurosTexte(pret.capitalRestant)}, intérêts ${eurosTexte(interets)}, indemnité ${eurosTexte(indemnite)}). Il a prélevé ${eurosTexte(preleve)} sur ton compte${resteDu > 0 ? ` ; il te réclame encore ${eurosTexte(resteDu)}` : ""}.`,
    },
    tresorerieApres: c.tresorerie - preleve,
  };
}

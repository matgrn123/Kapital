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

export type TypeEvenementPret = "remboursement_anticipe" | "report" | "impaye" | "incident_efface" | "decheance";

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
 * Prêt déchu : tout est exigible et a été prélevé sur le compte (512). Point d'accroche de
 * l'appel des sûretés (chantier D) : les garanties de ce prêt viennent réduire le découvert.
 */
export type PretDechu = {
  readonly pretId: string;
  readonly objet: ObjetPret;
  readonly mois: MoisJeu;
  readonly capitalExigible: Centimes;
  readonly interets: Centimes;
  readonly indemnite: Centimes;
  readonly totalExige: Centimes;
};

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

    // Déchéance du terme : tout le capital, les intérêts du mois et l'indemnité sont prélevés.
    if (incidentsApres >= r.nombreAvantDecheance) {
      const interets = interetsDuMois(pret.capitalRestant, pret.tauxAnnuel);
      const indemnite = centimes(Math.round(pret.capitalRestant * r.indemniteDecheanceTaux));
      const total = centimes(pret.capitalRestant + interets + indemnite);
      ecritures.push({
        id: `pret_decheance_${mois}_${id}`,
        mois,
        libelle: "Déchéance du terme : capital restant, intérêts et indemnité exigés",
        lignes: [
          { compte: "164", sens: "debit", montant: pret.capitalRestant },
          ...(interets > 0 ? [{ compte: "661", sens: "debit" as const, montant: interets }] : []),
          ...(indemnite > 0 ? [{ compte: "668", sens: "debit" as const, montant: indemnite }] : []),
          { compte: "512", sens: "credit", montant: total },
        ],
      });
      tresorerie -= total;
      const dechu: PretDechu = {
        pretId: id,
        objet: pret.objet,
        mois,
        capitalExigible: pret.capitalRestant,
        interets,
        indemnite,
        totalExige: total,
      };
      pretsDechus.push(dechu);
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
      evenements.push({
        cle: `pret_decheance_${mois}_${id}`,
        pretId: id,
        type: "decheance",
        mois,
        detail: {
          numero: ligne.numero,
          capital: pret.capitalRestant,
          interets,
          indemnite,
          total,
        },
      });
      explications.push({
        cle: "pret_decheance",
        message: `Déchéance du terme : après ${incidentsApres} échéances impayées, le prêteur a exigé et prélevé ${eurosTexte(total)} (capital ${eurosTexte(pret.capitalRestant)}, intérêts ${eurosTexte(interets)}, indemnité ${eurosTexte(indemnite)}).`,
      });
      prets.push({
        ...pret,
        capitalRestant: centimes(0),
        incidents: incidentsApres,
        echeancesALHeure: 0,
        dechuAuMois: mois,
        montantExige: total,
      });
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

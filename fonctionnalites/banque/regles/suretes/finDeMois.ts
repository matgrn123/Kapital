import { enregistrer } from "../../../../noyau/regles/comptabilite/index.js";
import type { EcritureComptable, GrandLivre } from "../../../../noyau/regles/comptabilite/types.js";
import type { Entreprise, Pret } from "../../../../noyau/regles/types/entreprise.js";
import { eurosTexte } from "../../../../noyau/regles/types/euros.js";
import { centimes, type MoisJeu } from "../../../../noyau/regles/types/primitifs.js";
import type { Explication } from "../../../../noyau/regles/types/resultatMois.js";
import { pretActif } from "../remboursement/echeancier.js";
import { prononcerDecheance, type EvenementPret, type PretDechu } from "../remboursement/finDeMois.js";
import type { ReglesRemboursement } from "../remboursement/parametres.js";
import {
  appelerSuretes,
  type ChangementLocalGaranties,
  type ChangementPointDeVenteGaranties,
  type EvenementAppelSurete,
} from "./appel.js";
import {
  suiteCovenants,
  verifierCovenants,
  type ConsequenceCovenants,
  type ConstatCovenant,
  type MesuresCovenants,
} from "./covenants.js";
import type { ReglesCovenants, ReglesSuretes } from "./regles.js";

// Fusion B + D : les garanties à la clôture du mois, juste après les échéances (chantier B).
//   1. Covenants : chaque prêt actif qui en a est vérifié. Premier mois de manquement :
//      avertissement ; N-ième mois de suite : déchéance du terme (prononcerDecheance, chantier B).
//   2. Appel des sûretés : pour chaque prêt déchu ce mois-ci (impayés ou covenants), le prêteur
//      réalise ses sûretés (appelerSuretes, chantier D) sur ce qui lui reste dû après avoir pris
//      la trésorerie disponible.
// Fonction pure ; voir decisions/B-remboursement.md et decisions/D-besoin-garanties.md (« Fusion »).

export type ConstatCovenantPret = ConstatCovenant & {
  readonly pretId: string;
  readonly mois: MoisJeu;
  readonly manquementsConsecutifs: number;
  readonly consequence: ConsequenceCovenants;
};

export type AppelSuretePret = EvenementAppelSurete & {
  readonly pretId: string;
  readonly mois: MoisJeu;
};

/** Ce que les garanties ont fait ce mois-ci, à enregistrer en base (migration 0050). */
export type BilanGarantiesMois = {
  readonly constatsCovenants: readonly ConstatCovenantPret[];
  readonly appelsSuretes: readonly AppelSuretePret[];
  readonly changementsLocaux: readonly ChangementLocalGaranties[];
  readonly changementsPointsDeVente: readonly ChangementPointDeVenteGaranties[];
};

export type ReglesGarantiesFinDeMois = {
  readonly remboursement: ReglesRemboursement;
  readonly suretes: ReglesSuretes;
  readonly covenants: ReglesCovenants;
};

export type ResultatGarantiesFinDeMois = BilanGarantiesMois & {
  readonly entreprise: Entreprise;
  readonly grandLivre: GrandLivre;
  readonly ecritures: readonly EcritureComptable[];
  /** Tous les prêts déchus du mois (impayés et covenants), avec le reste dû après les sûretés. */
  readonly pretsDechus: readonly PretDechu[];
  readonly evenements: readonly EvenementPret[];
  readonly explications: readonly Explication[];
  /** Trésorerie (512) après les prélèvements et ce que les ventes forcées ont rendu. */
  readonly tresorerie: number;
};

export function traiterGarantiesFinDeMois(e: {
  /** Entreprise après les échéances du mois (ses prêts déchus portent déjà leur reste dû). */
  readonly entreprise: Entreprise;
  /** Grand livre de la clôture, où s'ajoutent les écritures des garanties. */
  readonly grandLivre: GrandLivre;
  /** Prêts déchus par les impayés ce mois-ci (chantier B). */
  readonly pretsDechus: readonly PretDechu[];
  readonly mois: MoisJeu;
  /** Trésorerie (512) à ce moment de la clôture. */
  readonly tresorerie: number;
  /**
   * Fonds propres et EBE annuel de l'entreprise (dette et trésorerie sont relues ici). null :
   * données indisponibles, aucun covenant n'est vérifié ce mois-ci.
   */
  readonly mesures: Pick<MesuresCovenants, "fondsPropres" | "ebeAnnuel"> | null;
  readonly regles: ReglesGarantiesFinDeMois;
}): ResultatGarantiesFinDeMois {
  const { mois, regles } = e;
  let ent = e.entreprise;
  let gl = e.grandLivre;
  let tresorerie = e.tresorerie;
  const ecritures: EcritureComptable[] = [];
  const evenements: EvenementPret[] = [];
  const explications: Explication[] = [];
  const constats: ConstatCovenantPret[] = [];
  const appels: AppelSuretePret[] = [];
  const changementsLocaux: ChangementLocalGaranties[] = [];
  const changementsPointsDeVente: ChangementPointDeVenteGaranties[] = [];
  const dechus: PretDechu[] = [...e.pretsDechus];

  const remplacerPret = (p: Pret) => {
    ent = { ...ent, prets: ent.prets.map((x) => (x.id === p.id ? p : x)) };
  };

  // 1. Covenants, mesurés sur toute l'entreprise après les échéances du mois.
  if (e.mesures) {
    const mesures: MesuresCovenants = {
      ...e.mesures,
      detteFinanciere: ent.prets.reduce((t, p) => t + Math.max(0, p.capitalRestant), 0),
      tresorerie,
    };
    for (const pret of ent.prets) {
      if (!pretActif(pret) || !pret.covenants || pret.covenants.length === 0) continue;
      const id = pret.id as string;
      const resultats = verifierCovenants(pret.covenants, mesures, regles.covenants);
      const suite = suiteCovenants(pret.manquementsCovenants ?? 0, resultats, regles.covenants);
      for (const c of resultats) {
        constats.push({ ...c, pretId: id, mois, manquementsConsecutifs: suite.manquementsConsecutifs, consequence: suite.consequence });
      }
      const pretSuivi: Pret = { ...pret, manquementsCovenants: suite.manquementsConsecutifs };
      if (suite.consequence === "avertissement") {
        evenements.push({
          cle: `pret_covenant_avertissement_${mois}_${id}`,
          pretId: id,
          type: "covenant_avertissement",
          mois,
          detail: {
            manquements: suite.manquementsConsecutifs,
            avantExigibilite: regles.covenants.manquementsAvantExigibilite - suite.manquementsConsecutifs,
          },
        });
        explications.push({
          cle: "pret_covenant_avertissement",
          message:
            "Engagement de ton contrat de prêt non respecté ce mois-ci (covenant) : le prêteur t'adresse un avertissement. S'il n'est toujours pas respecté le mois prochain, il peut exiger tout le prêt.",
        });
      }
      if (suite.consequence === "exigible") {
        // L'échéance du mois a déjà été traitée (payée ou impayée) : pas d'intérêts en plus.
        const d = prononcerDecheance(
          pretSuivi,
          { mois, tresorerie, interets: centimes(0), motif: "covenants", numero: null },
          regles.remboursement,
        );
        for (const ec of d.ecritures) {
          gl = enregistrer(gl, ec);
          ecritures.push(ec);
        }
        tresorerie = d.tresorerieApres;
        dechus.push(d.dechu);
        evenements.push(d.evenement);
        explications.push(d.explication);
        remplacerPret(d.pret);
        continue;
      }
      remplacerPret(pretSuivi);
    }
  }

  // 2. Appel des sûretés de chaque prêt déchu ce mois-ci.
  const dechusApres: PretDechu[] = [];
  for (const dechu of dechus) {
    const pret = ent.prets.find((p) => (p.id as string) === dechu.pretId);
    const suretes = pret?.suretes ?? [];
    if (!pret || suretes.length === 0 || pret.capitalRestant <= 0) {
      dechusApres.push({ ...dechu, resteDuApresSuretes: centimes(Math.max(0, pret?.capitalRestant ?? dechu.resteDu)) });
      continue;
    }
    const r = appelerSuretes({
      entreprise: { ...ent, tresorerie: centimes(tresorerie) },
      pret,
      suretes,
      mois,
      grandLivre: gl,
      regles: regles.suretes,
    });
    gl = r.grandLivre;
    ecritures.push(...r.ecritures);
    ent = r.entreprise;
    tresorerie = r.entreprise.tresorerie;
    changementsLocaux.push(...r.changementsLocaux);
    changementsPointsDeVente.push(...r.changementsPointsDeVente);
    for (const ev of r.evenements) {
      appels.push({ ...ev, pretId: dechu.pretId, mois });
      explications.push({ cle: `surete_${ev.type}`, message: ev.message });
    }
    const totalImpute = r.evenements.reduce((t, ev) => t + ev.montantImpute, 0);
    evenements.push({
      cle: `pret_suretes_appelees_${mois}_${dechu.pretId}`,
      pretId: dechu.pretId,
      type: "suretes_appelees",
      mois,
      detail: {
        suretes: r.evenements.length,
        impute: totalImpute,
        garantPublic: r.indemniteGarantPublic,
        resteDu: r.resteDu,
      },
    });
    if (r.resteDu <= 0) {
      explications.push({
        cle: "pret_suretes_solde",
        message: `Les garanties ont couvert toute la dette : le prêt est soldé (${eurosTexte(totalImpute)} récupérés par le prêteur).`,
      });
    }
    dechusApres.push({ ...dechu, resteDuApresSuretes: centimes(r.resteDu) });
  }

  return {
    entreprise: ent,
    grandLivre: gl,
    ecritures,
    pretsDechus: dechusApres,
    evenements,
    explications,
    tresorerie,
    constatsCovenants: constats,
    appelsSuretes: appels,
    changementsLocaux,
    changementsPointsDeVente,
  };
}

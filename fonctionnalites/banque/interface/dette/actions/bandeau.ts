import {
  echeanceDuMois,
  pretActif,
  type Pret,
  type ReglesRemboursement,
} from "@kapital/engine";
import { libelleMois } from "../../../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../../../apps/web/lib/formatage";

// Chantier B : ce que dit le bandeau d'incidents de l'onglet « Ma dette ». Fonction pure : les
// chiffres viennent des prêts (moteur) et des événements enregistrés ; rien n'est calculé ici
// qui décide quoi que ce soit.

export type EvenementImpaye = {
  readonly pretId: string;
  readonly mois: number;
  readonly montantEcheance: number;
  readonly penalite: number;
};

/** Fusion B + D : déchéance enregistrée (evenements_prets, type « decheance »). */
export type EvenementDecheance = {
  readonly pretId: string;
  readonly motif: "impayes" | "covenants";
  /** Prélevé sur le compte, jamais sous zéro. */
  readonly preleve: number;
  /** Créance du prêteur après le prélèvement, avant les garanties. */
  readonly resteDu: number;
};

/** Fusion B + D : sûretés appelées (evenements_prets, type « suretes_appelees »). */
export type EvenementAppel = {
  readonly pretId: string;
  /** Somme récupérée par le prêteur sur tes garanties (ventes forcées, caution). */
  readonly impute: number;
  /** Versé à la banque par le garant public (ta dette ne baisse pas). */
  readonly garantPublic: number;
};

export type PretAffiche = {
  readonly pret: Pret;
  /** Libellé court du prêt, ex. « prêt équipement ». */
  readonly libelle: string;
  /** Statut en base : actif, solde, defaut. */
  readonly statut: string;
};

export type NiveauBandeau = "a_surveiller" | "dangereux";

export type AlerteIncident = {
  readonly pretId: string;
  readonly niveau: NiveauBandeau;
  readonly titre: string;
  readonly constat: string;
  readonly consequence: string;
  readonly conseil: string;
};

export type EtatBandeau = {
  readonly niveau: NiveauBandeau;
  readonly alertes: readonly AlerteIncident[];
} | null;

const euros = (c: number) => `${formaterEuros(c)} €`;

export function etatBandeau(e: {
  readonly prets: readonly PretAffiche[];
  readonly impayes: readonly EvenementImpaye[];
  readonly decheances?: readonly EvenementDecheance[];
  readonly appels?: readonly EvenementAppel[];
  readonly tresorerie: number;
  readonly mois: number;
  readonly regles: ReglesRemboursement;
}): EtatBandeau {
  const r = e.regles.incident;
  const alertes: AlerteIncident[] = [];
  const decouvert = euros(-r.decouvertAutorise);

  for (const { pret, libelle, statut } of e.prets) {
    const id = pret.id as string;
    const decheance = e.decheances?.find((d) => d.pretId === id);
    const appel = e.appels?.find((a) => a.pretId === id);
    // Fusion B + D : une déchéance couverte par les garanties solde le prêt ; on le dit un mois.
    if (statut === "solde") {
      if (pret.dechuAuMois !== undefined && e.mois - pret.dechuAuMois <= 1) {
        alertes.push({
          pretId: id,
          niveau: "a_surveiller",
          titre: "Prêt soldé par tes garanties",
          constat: `Le prêteur a exigé tout ton ${libelle} (${libelleMois(pret.dechuAuMois)}) et s'est payé sur tes garanties${appel ? ` (${euros(appel.impute)})` : ""}.`,
          consequence: "Ta dette envers lui est éteinte, mais tu as perdu ce que tu avais donné en garantie.",
          conseil: "Regarde l'onglet « Garanties » pour voir ce qui a été vendu ou payé, et ce que tu dois maintenant à ton dirigeant.",
        });
      }
      continue;
    }
    if (statut === "defaut" || pret.dechuAuMois !== undefined) {
      const cause =
        decheance?.motif === "covenants"
          ? "Un engagement de ton contrat (covenant) n'a pas été respecté deux mois de suite : le prêteur"
          : `Après ${r.nombreAvantDecheance} échéances impayées, le prêteur`;
      const morceaux = [
        decheance ? `il a pris ${euros(decheance.preleve)} sur ton compte (jamais plus que ce qu'il y avait)` : null,
        appel && appel.impute > 0 ? `tes garanties lui ont rapporté ${euros(appel.impute)}` : null,
        `il te réclame encore ${euros(pret.capitalRestant)}`,
      ].filter((x): x is string => x !== null);
      alertes.push({
        pretId: id,
        niveau: "dangereux",
        titre: "Déchéance du terme",
        constat: `${cause} a exigé tout ce qui restait dû sur ton ${libelle}${pret.montantExige !== undefined ? `, soit ${euros(pret.montantExige)}` : ""}${pret.dechuAuMois !== undefined ? ` (${libelleMois(pret.dechuAuMois)})` : ""}.`,
        consequence: `${morceaux.join(" ; ")}. Ton entreprise est « en difficulté ».`.replace(/^./, (c) => c.toUpperCase()),
        conseil: "Fais rentrer de l'argent au plus vite (vends ton stock, réduis tes dépenses) pour rembourser ce reste.",
      });
      continue;
    }
    if (!pretActif(pret)) continue;
    // Fusion B + D : covenant manqué ce mois-ci, avertissement avant l'exigibilité.
    if ((pret.manquementsCovenants ?? 0) > 0) {
      alertes.push({
        pretId: id,
        niveau: "a_surveiller",
        titre: "Engagement du contrat non respecté",
        constat: `Ton ${libelle} contient des engagements financiers (covenants) : l'un d'eux n'a pas été tenu à la dernière fin de mois.`,
        consequence: "Si c'est encore le cas à la fin du mois prochain, le prêteur peut exiger tout le prêt d'un coup.",
        conseil: "Regarde l'onglet « Garanties » : la jauge de chaque covenant montre ce qu'il faut redresser.",
      });
    }
    const incidents = pret.incidents ?? 0;
    if (incidents > 0) {
      const dernier = [...e.impayes].filter((i) => i.pretId === id).sort((a, b) => b.mois - a.mois)[0];
      const restants = r.nombreAvantDecheance - incidents;
      const dangereux = restants <= 1;
      const aLHeure = pret.echeancesALHeure ?? 0;
      alertes.push({
        pretId: id,
        niveau: dangereux ? "dangereux" : "a_surveiller",
        titre: dangereux ? "Mise en demeure" : "Échéance impayée",
        constat: dernier
          ? `Échéance de ${libelleMois(dernier.mois)} impayée sur ton ${libelle} (${euros(dernier.montantEcheance)}). Pénalité prélevée : ${euros(dernier.penalite)}.`
          : `${incidents} échéance${incidents > 1 ? "s" : ""} impayée${incidents > 1 ? "s" : ""} en cours sur ton ${libelle}.`,
        consequence:
          restants <= 1
            ? `Encore 1 impayé et la banque exige tout le capital restant (${euros(pret.capitalRestant)}).`
            : `Encore ${restants} impayés et la banque exige tout le capital restant (${euros(pret.capitalRestant)}).`,
        conseil: `Garde ta trésorerie au-dessus de ${decouvert} à la fin du mois. ${r.echeancesPourEffacer - aLHeure} échéance${r.echeancesPourEffacer - aLHeure > 1 ? "s" : ""} payée${r.echeancesPourEffacer - aLHeure > 1 ? "s" : ""} à l'heure effaceront cet impayé.`,
      });
      continue;
    }
  }

  // Prévision : les échéances de fin de mois ne passeraient pas avec la trésorerie actuelle.
  if (alertes.length === 0) {
    const dues = e.prets
      .map((p) => ({ p, ligne: echeanceDuMois(p.pret, e.mois) }))
      .filter((x) => x.ligne !== null);
    const total = dues.reduce((s, x) => s + x.ligne!.montant, 0);
    if (dues.length > 0 && e.tresorerie - total < -r.decouvertAutorise) {
      alertes.push({
        pretId: dues[0]!.p.pret.id as string,
        niveau: "a_surveiller",
        titre: "Échéance menacée",
        constat: `À la fin du mois, ${dues.length > 1 ? "tes échéances" : "ton échéance"} de ${euros(total)} ne ${dues.length > 1 ? "passeront" : "passera"} pas : ta trésorerie (${euros(e.tresorerie)}) tomberait sous le découvert autorisé de ${decouvert}.`,
        consequence: `Une échéance impayée coûte une pénalité de ${Math.round(r.penaliteTaux * 100)} % et compte comme un incident auprès de la banque.`,
        conseil: "Fais rentrer de la trésorerie avant la fin du mois, ou demande un report de l'échéance.",
      });
    }
  }

  if (alertes.length === 0) return null;
  const niveau: NiveauBandeau = alertes.some((a) => a.niveau === "dangereux") ? "dangereux" : "a_surveiller";
  return { niveau, alertes };
}

export function libellePret(objet: string): string {
  return objet === "immobilier" ? "prêt immobilier" : objet === "equipement" ? "prêt d'équipement" : "prêt de trésorerie";
}

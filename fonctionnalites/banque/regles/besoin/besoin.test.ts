import { describe, expect, it } from "vitest";
import { chargerParametresV1 } from "@kapital/content";
import type { Pret } from "../../../../noyau/regles/types/entreprise.js";
import { centimes, idPret, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import { genererEcheancier } from "../calculs.js";
import { reglesPretDepuis } from "../capacite.js";
import {
  analyserBesoin,
  bfrBesoin,
  coussinBesoin,
  echeancesAVenirBesoin,
  fluxMensuelsBesoin,
  lienEmprunter,
  planFinancementBesoin,
  rythmeMensuelBesoin,
  type DonneesBesoin,
  type FluxMensuelBesoin,
  type LigneFluxBesoin,
} from "./besoin.js";
import { reglesBesoinDepuis } from "./regles.js";

const PARAMS = chargerParametresV1();
const R = reglesBesoinDepuis(PARAMS);
const RP = reglesPretDepuis(PARAMS);
const M = 24_330;

function l(ecritureId: string, mois: number, compte: string, sens: "debit" | "credit", montant: number): LigneFluxBesoin {
  return { ecritureId, mois, compte, sens, montant };
}

describe("fluxMensuelsBesoin", () => {
  const lignes: LigneFluxBesoin[] = [
    // mois M−3 : création (capital, exclu), vente 1 000 €, loyer 400 €
    l("cap", M - 3, "512", "debit", 1_000_000), l("cap", M - 3, "101", "credit", 1_000_000),
    l("v1", M - 3, "512", "debit", 100_000), l("v1", M - 3, "707", "credit", 100_000),
    l("loy1", M - 3, "613", "debit", 40_000), l("loy1", M - 3, "512", "credit", 40_000),
    // mois M−2 : prêt (exclu), achat de matériel (exclu), vente
    l("pret", M - 2, "512", "debit", 500_000), l("pret", M - 2, "164", "credit", 500_000),
    l("mat", M - 2, "2154", "debit", 300_000), l("mat", M - 2, "512", "credit", 300_000),
    l("v2", M - 2, "512", "debit", 200_000), l("v2", M - 2, "707", "credit", 200_000),
    // mois M−1 : échéance de prêt (exclue, projetée à part), salaire
    l("ech", M - 1, "164", "debit", 20_000), l("ech", M - 1, "661", "debit", 2_000), l("ech", M - 1, "512", "credit", 22_000),
    l("sal", M - 1, "641", "debit", 150_000), l("sal", M - 1, "512", "credit", 150_000),
    // mois courant : ignoré (pas clos)
    l("v3", M, "512", "debit", 999_999), l("v3", M, "707", "credit", 999_999),
  ];

  it("garde l'exploitation des mois clos, écarte financement et investissement", () => {
    expect(fluxMensuelsBesoin(lignes, M, 3)).toEqual([
      { mois: M - 3, encaissements: 100_000, decaissements: 40_000, chiffreAffairesHt: 100_000 },
      { mois: M - 2, encaissements: 200_000, decaissements: 0, chiffreAffairesHt: 200_000 },
      { mois: M - 1, encaissements: 0, decaissements: 150_000, chiffreAffairesHt: 0 },
    ]);
  });

  it("ne remonte pas avant le premier mois d'activité", () => {
    expect(fluxMensuelsBesoin(lignes, M, 12)).toHaveLength(3);
    expect(fluxMensuelsBesoin([], M, 3)).toEqual([]);
  });
});

describe("rythme, coussin, BFR", () => {
  const h: FluxMensuelBesoin[] = [
    { mois: 1, encaissements: 300_000, decaissements: 200_000, chiffreAffairesHt: 250_000 },
    { mois: 2, encaissements: 400_000, decaissements: 250_000, chiffreAffairesHt: 350_000 },
  ];

  it("moyenne des mois observés ; fiabilité partielle sous 3 mois", () => {
    const r = rythmeMensuelBesoin(h, R);
    expect(r).toMatchObject({ encaissements: 350_000, decaissements: 225_000, flux: 125_000, chiffreAffairesHt: 300_000, moisObserves: 2, fiabilite: "partielle" });
    expect(rythmeMensuelBesoin([], R).fiabilite).toBe("aucune");
  });

  it("coussin = un mois de décaissements, jamais sous le minimum", () => {
    expect(coussinBesoin(rythmeMensuelBesoin(h, R), R)).toBe(225_000);
    expect(coussinBesoin(rythmeMensuelBesoin([], R), R)).toBe(200_000);
  });

  it("BFR = stocks + créances − fournisseurs, en mois de ventes", () => {
    const b = bfrBesoin({ stocks: 500_000, creances: 200_000, dettesFournisseurs: 100_000 }, 300_000, R);
    expect(b.montant).toBe(600_000);
    expect(b.enMoisDeVentes).toBe(2);
    expect(b.niveau).toBe("sain");
    expect(bfrBesoin({ stocks: 900_000, creances: 0, dettesFournisseurs: 0 }, 300_000, R).niveau).toBe("surveiller");
    expect(bfrBesoin({ stocks: 1, creances: 0, dettesFournisseurs: 0 }, 0, R).enMoisDeVentes).toBeNull();
  });
});

describe("echeancesAVenirBesoin", () => {
  it("reprend l'échéancier du prêt, sans les échéances déjà payées", () => {
    const ech = genererEcheancier(centimes(1_200_000), 0.05, 12);
    const pret: Pret = {
      id: idPret("p"),
      objet: "tresorerie",
      capitalInitial: centimes(1_200_000),
      // deux échéances déjà payées
      capitalRestant: ech[1]!.capitalRestantApres,
      tauxAnnuel: 0.05,
      dureeTotaleMois: 12,
      moisDebut: moisJeu(M - 2),
    };
    const r = echeancesAVenirBesoin([pret], M, 12);
    // mois M = échéance n° 2 (déjà payée) : absente ; M+1 = n° 3 ; dernière = n° 12 au mois M+10
    expect(r[0]).toEqual({ mois: M + 1, capital: ech[2]!.amortissement, interets: ech[2]!.interets });
    expect(r).toHaveLength(10);
    expect(r.at(-1)!.mois).toBe(M + 10);
  });
});

function donnees(p: Partial<DonneesBesoin> = {}): DonneesBesoin {
  return {
    moisCourant: M,
    tresorerie: 1_000_000,
    stocks: 400_000,
    creances: 100_000,
    dettesFournisseurs: 50_000,
    historique: [
      { mois: M - 3, encaissements: 500_000, decaissements: 400_000, chiffreAffairesHt: 450_000 },
      { mois: M - 2, encaissements: 500_000, decaissements: 400_000, chiffreAffairesHt: 450_000 },
      { mois: M - 1, encaissements: 500_000, decaissements: 400_000, chiffreAffairesHt: 450_000 },
    ],
    echeances: [],
    projets: [],
    ...p,
  };
}

describe("plan de financement et besoin", () => {
  it("activité rentable, pas de projet : pas de besoin, conseil « pas besoin d'emprunter »", () => {
    const a = analyserBesoin(donnees(), R, RP);
    expect(a.besoin).toBe(0);
    expect(a.plan.lignes).toHaveLength(12);
    expect(a.plan.lignes.at(-1)!.tresorerieFin).toBe(1_000_000 + 12 * 100_000);
    expect(a.alerte.niveau).toBe("sain");
    expect(a.conseils.map((c) => c.outil)).toEqual(["aucun"]);
  });

  it("achat de matériel dans 2 mois : besoin au point bas, conseil de prêt d'équipement pré-rempli", () => {
    const d = donnees({ projets: [{ id: "a", nature: "materiel", libelle: "Machines", montant: 2_500_000, moisDecalage: 2 }] });
    const a = analyserBesoin(d, R, RP);
    // point bas au mois M+2 : 1 000 000 + 3 × 100 000 − 2 500 000 = −1 200 000 ; coussin 400 000
    expect(a.plan.pointBas).toEqual({ mois: M + 2, index: 2, tresorerie: -1_200_000 });
    expect(a.besoin).toBe(1_600_000);
    const dc = a.decomposition;
    expect(dc.tresorerieActuelle + dc.fluxActivite - dc.remboursements - dc.investissements).toBe(dc.tresoreriePointBas);
    expect(dc.coussin - dc.tresoreriePointBas).toBe(dc.besoin);
    const c = a.conseils.find((x) => x.outil === "equipement")!;
    expect(c.montant).toBe(1_600_000);
    expect(c.dureeMois).toBe(48);
    expect(c.lien).toBe("/banque?onglet=emprunter&objet=equipement&montant=1600000&duree=48");
    // l'alerte ne tient pas compte des projets : la situation actuelle reste saine
    expect(a.alerte.niveau).toBe("sain");
  });

  it("le besoin se partage : projet long d'abord, le reste en prêt de trésorerie (arrondi au millier)", () => {
    const d = donnees({
      tresorerie: 100_000,
      projets: [{ id: "l", nature: "local", libelle: "Local", montant: 500_000, moisDecalage: 0 }],
      echeances: [{ mois: M, capital: 300_000, interets: 20_000 }],
    });
    const a = analyserBesoin(d, R, RP);
    // point bas M : 100 000 + 100 000 − 320 000 − 500 000 = −620 000 ; besoin = 400 000 + 620 000
    expect(a.besoin).toBe(1_020_000);
    const immo = a.conseils.find((x) => x.outil === "immobilier")!;
    const treso = a.conseils.find((x) => x.outil === "tresorerie")!;
    expect(immo.montant).toBe(500_000);
    expect(immo.dureeMois).toBe(180);
    expect(treso.montant).toBe(600_000); // 520 000 arrondi au millier d'euros supérieur
    expect(treso.dureeMois).toBe(12);
  });

  it("activité qui perd de l'argent : alerte de découvert et conseil d'agir sur l'activité", () => {
    const d = donnees({
      tresorerie: 300_000,
      historique: [{ mois: M - 1, encaissements: 200_000, decaissements: 350_000, chiffreAffairesHt: 180_000 }],
    });
    const a = analyserBesoin(d, R, RP);
    expect(a.alerte.niveau).toBe("danger");
    expect(a.alerte.premierMoisDecouvert).toBe(M + 2); // 300 000 → 150 000 → 0 → −150 000
    expect(a.alerte.fiabilite).toBe("partielle");
    expect(a.conseils[0]!.outil).toBe("activite");
    expect(a.conseils.some((c) => c.outil === "tresorerie")).toBe(true);
  });

  it("trésorerie sous le coussin sans découvert : à surveiller", () => {
    const a = analyserBesoin(donnees({ tresorerie: 100_000 }), R, RP);
    expect(a.alerte.niveau).toBe("surveiller");
  });

  it("plafond du prêt dépassé : montant borné et signalé", () => {
    const d = donnees({ tresorerie: 0, projets: [{ id: "x", nature: "materiel", libelle: "Usine", montant: 50_000_000, moisDecalage: 0 }] });
    const c = analyserBesoin(d, R, RP).conseils.find((x) => x.outil === "equipement")!;
    expect(c.montant).toBe(RP.parObjet.equipement.plafondMontant);
    expect(c.depassePlafond).toBe(true);
  });

  it("emplois, ressources et variation de trésorerie sont cohérents", () => {
    const d = donnees({ echeances: [{ mois: M + 1, capital: 50_000, interets: 5_000 }], projets: [{ id: "s", nature: "stock", libelle: "Stock", montant: 70_000, moisDecalage: 3 }] });
    const p = planFinancementBesoin(d, rythmeMensuelBesoin(d.historique, R), 12);
    expect(p.emplois).toEqual({ investissements: 70_000, remboursementsCapital: 50_000, total: 120_000 });
    expect(p.ressources.autofinancement).toBe(12 * 100_000 - 5_000);
    expect(d.tresorerie + p.variationTresorerie).toBe(p.lignes.at(-1)!.tresorerieFin);
  });

  it("lien vers « Emprunter »", () => {
    expect(lienEmprunter("tresorerie", 100_000, 12)).toBe("/banque?onglet=emprunter&objet=tresorerie&montant=100000&duree=12");
  });
});

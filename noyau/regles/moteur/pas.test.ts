import { chargerParametresV1, type Parametres } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { enEquilibre, enregistrer, planComptableV1 } from "../comptabilite/index.js";
import type { EcritureComptable } from "../comptabilite/types.js";
import type { Entreprise } from "../types/entreprise.js";
import type { MarketInputs } from "../types/marketInputs.js";
import {
  centimes,
  graine,
  idEntreprise,
  idMatiere,
  idPret,
  idProduit,
  idSalarie,
  moisJeu,
  type MoisJeu,
} from "../types/primitifs.js";
import {
  cumulDemarrantAuPas,
  type CumulMois,
  type DonneesFinMois,
  type DonneesFlux,
  type DonneesReellesMois,
  type ResultatClotureEntreprise,
} from "./donneesMois.js";
import { simulerPas } from "./pas.js";
import { simulerMoisEntreprise } from "./simulerMois.js";
import { configTempsDepuis, indexDuMois, pasDansLeMois } from "./temps.js";
import { eurosTexte } from "../types/euros.js";
import { postesALaSignature } from "../../../fonctionnalites/production/regles/atelier/effetsPlan.js";
import { chargerModulesV1 } from "@kapital/content";

const MODULES_CATALOGUE = chargerModulesV1();

// ---------------------------------------------------------------------------
// Scénario
// ---------------------------------------------------------------------------

const PARAMS_REELS = chargerParametresV1();
const G = graine(42);
// Un mois de jeu est un mois calendaire réel. Le mois des scénarios est mars 2026 : 31 jours
// moins l'heure perdue au passage à l'heure d'été. Les scénarios courants tournent avec un pas
// de 60 minutes (743 pas) pour rester rapides ; un test dédié rejoue le rythme réel
// (1 minute par pas, 44 580 pas).
const MOIS = indexDuMois(2026, 3);
const NB_PAS = pasDansLeMois(configTempsDepuis(paramsNeutres()), MOIS); // 743

/**
 * Paramètres « neutres » : marché petit (environ 150 pièces vendues en direct
 * par mois, donc 1 à 3 pièces par pas) et jauges de marque qui ne bougent pas.
 * Dans ces conditions, avancer d'un bloc ou pas à pas doit donner exactement
 * les mêmes comptes.
 */
function paramsNeutres(minutesParPas = 60): Parametres {
  const p: Parametres = { ...PARAMS_REELS };
  const fixer = (cle: string, valeur: number) => {
    p[cle] = { ...PARAMS_REELS[cle]!, valeur };
  };
  fixer("taille_marche_mois_milieu", 1500);
  fixer("decroissance_notoriete_mois", 0);
  fixer("decroissance_desirabilite_mois", 0);
  fixer("image_decroissance_mois", 0);
  fixer("image_attraction_produits_mois", 0);
  fixer("image_attraction_esg_mois", 0);
  fixer("temps_minutes_reelles_par_pas", minutesParPas);
  fixer("taux_chute_matiere_defaut", 0);
  return p;
}

const MARKET: MarketInputs = {
  mois: moisJeu(MOIS - 1),
  smicHoraireBrut: centimes(1231),
  tauxEstrAnnuel: 0.035,
  prixElectriciteParKwh: centimes(16),
  coursCotonParKg: centimes(180),
  inflationMensuelle: 0.002,
};

const PRODUIT = idProduit("prod_tshirt");
const MATIERE = idMatiere("mat_coton");

/**
 * Coût moyen constant à 15 € la pièce : la matière coûte 15 € l'unité et la
 * production consomme 1 unité par pièce. Le coût moyen pondéré ne bouge donc
 * pas pendant le mois, ce qui isole ce que l'on teste (le découpage du temps).
 */
function entrepriseDeTest(surcharge: Partial<Entreprise> = {}): Entreprise {
  return {
    id: idEntreprise("ent_a"),
    nom: "Atelier A",
    gamme: "milieu",
    etape: 1,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(5_000_000),
    stocksMatiere: [{ matiere: MATIERE, quantite: 1000, valeurTotale: centimes(1_500_000) }],
    stocksFinis: [{ produit: PRODUIT, quantite: 2000, valeurTotale: centimes(3_000_000) }],
    salaries: [1, 2, 3].map((i) => ({
      id: idSalarie(`s${i}`),
      poste: "artisan" as const,
      salaireBrutMensuel: centimes(186702),
      ancienneteMois: 6,
      experienceMois: 6,
    })),
    ateliers: [{ surfaceM2: 150, loyerMensuel: centimes(250_000), modules: postesALaSignature(3, MODULES_CATALOGUE) }],
    marque: { notoriete: 50, desirabilite: 50 },
    prets: [
      {
        id: idPret("p1"),
        capitalInitial: centimes(1_000_000),
        capitalRestant: centimes(1_000_000),
        tauxAnnuel: 0.04,
        dureeTotaleMois: 24,
        objet: "tresorerie",
        moisDebut: moisJeu(MOIS - 1),
      },
    ],
    catalogue: [
      {
        produit: PRODUIT,
        qualiteVisee: 60,
        prix: { vente_directe: centimes(3000), revendeur: centimes(1800) },
        productionMensuelleCible: 60,
        // 1 unité par pièce, sans fournitures, 30 min : le coût moyen reste à 15 €.
        fabrication: {
          matiere: MATIERE,
          consommationParPiece: 1,
          fournituresParPiece: centimes(0),
          tempsStandardMinutes: 30,
        },
      },
    ],
    ...surcharge,
  };
}

const FLUX_VIDE: DonneesFlux = {
  livraisonsMatiere: [],
  livraisonsFaconniers: [],
  depensesMarketing: [],
  creancesAEncaisser: [],
};
const FIN_VIDE: DonneesFinMois = { tvaAPayerCeMois: centimes(0), moisDecouvertConsecutifs: 0 };

type Trace = {
  readonly entreprisesParPas: readonly Entreprise[];
  readonly cumulsParPas: readonly (CumulMois | null)[];
  readonly ecrituresParPas: readonly (readonly EcritureComptable[])[];
  /** Toutes les écritures du mois, flux de chaque pas puis clôture. */
  readonly ecrituresDuMois: readonly EcritureComptable[];
  readonly cloture: ResultatClotureEntreprise;
};

type OptionsMois = {
  readonly params?: Parametres;
  readonly mois?: MoisJeu;
  readonly fluxDuPas?: (index: number) => DonneesFlux;
  readonly fin?: DonneesFinMois;
  /** Simule le serveur : tout l'état passe par du JSON entre deux pas. */
  readonly viaJson?: boolean;
};

/** Joue un mois complet, pas par pas, comme le fera le serveur (TP-2). */
function jouerUnMois(depart: Entreprise, o: OptionsMois = {}): Trace {
  const params = o.params ?? paramsNeutres();
  const mois = o.mois ?? MOIS;
  const nbPas = pasDansLeMois(configTempsDepuis(params), mois);
  let ent = depart;
  let cumul: CumulMois | null = null;
  const entreprisesParPas: Entreprise[] = [];
  const cumulsParPas: (CumulMois | null)[] = [];
  const ecrituresParPas: (readonly EcritureComptable[])[] = [];
  let cloture: ResultatClotureEntreprise | null = null;

  for (let i = 0; i < nbPas; i++) {
    const dernier = i === nbPas - 1;
    const r = simulerPas(
      ent,
      cumul,
      o.fluxDuPas?.(i) ?? FLUX_VIDE,
      dernier ? (o.fin ?? FIN_VIDE) : null,
      MARKET,
      params,
      G,
      mois,
      i,
    );
    ent = r.entrepriseApres;
    cumul = r.cumul;
    if (o.viaJson) {
      ent = JSON.parse(JSON.stringify(ent)) as Entreprise;
      cumul = cumul === null ? null : (JSON.parse(JSON.stringify(cumul)) as CumulMois);
    }
    entreprisesParPas.push(ent);
    cumulsParPas.push(cumul);
    ecrituresParPas.push(r.ecrituresDuPas);
    if (r.cloture) cloture = r.cloture;
  }
  if (!cloture) throw new Error("le dernier pas aurait dû clôturer le mois");
  return { entreprisesParPas, cumulsParPas, ecrituresParPas, ecrituresDuMois: ecrituresParPas.flat(), cloture };
}

function soldesParCompte(ecritures: readonly EcritureComptable[]): Record<string, number> {
  const s: Record<string, number> = {};
  for (const e of ecritures) {
    for (const l of e.lignes) {
      s[l.compte] = (s[l.compte] ?? 0) + (l.sens === "debit" ? l.montant : -l.montant);
    }
  }
  return s;
}

function piecesDansLibelles(ecritures: readonly EcritureComptable[], prefixe: string): number[] {
  return ecritures
    .filter((e) => e.libelle.startsWith(prefixe))
    .map((e) => Number(/ (\d+) /.exec(e.libelle)?.[1] ?? 0));
}

// ---------------------------------------------------------------------------
// Critère d'acceptation : un mois en bloc = un mois pas à pas
// ---------------------------------------------------------------------------

describe("simulerPas — un mois en bloc donne le même état que le mois pas à pas", () => {
  // mars (heure perdue), octobre (heure gagnée), février, décembre (fin d'exercice)
  it.each([MOIS, indexDuMois(2026, 10), indexDuMois(2027, 2), indexDuMois(2026, 12)])("mois %i : mêmes comptes, mêmes stocks, même état final", (m) => {
    const mois = moisJeu(m);
    const bloc = simulerMoisEntreprise(
      entrepriseDeTest(),
      { ...FLUX_VIDE, ...FIN_VIDE } as DonneesReellesMois,
      MARKET,
      paramsNeutres(),
      G,
      mois,
    );
    const pas = jouerUnMois(entrepriseDeTest(), { mois });

    expect(pas.cloture.entrepriseApres).toEqual(bloc.entrepriseApres);
    expect(soldesParCompte(pas.ecrituresDuMois)).toEqual(soldesParCompte(bloc.ecritures));
    expect(pas.cloture.ventesPerdues).toEqual(bloc.ventesPerdues);
    expect(pas.cloture.explications).toEqual(bloc.explications);
    expect(pas.cloture.moisDecouvertConsecutifsApres).toBe(bloc.moisDecouvertConsecutifsApres);
    expect(pas.entreprisesParPas.at(-1)).toEqual(bloc.entrepriseApres);
  });

  it("vend le même nombre de pièces même si chaque pas en vend moins de deux", () => {
    const bloc = simulerMoisEntreprise(
      entrepriseDeTest(),
      { ...FLUX_VIDE, ...FIN_VIDE } as DonneesReellesMois,
      MARKET,
      paramsNeutres(),
      G,
      MOIS,
    );
    const pas = jouerUnMois(entrepriseDeTest());

    const totalBloc = piecesDansLibelles(bloc.ecritures, "Vente directe").reduce((a, b) => a + b, 0);
    const parPas = pas.ecrituresParPas.flatMap((e) => piecesDansLibelles(e, "Vente directe"));
    expect(totalBloc).toBeGreaterThan(100);
    expect(parPas.reduce((a, b) => a + b, 0)).toBe(totalBloc);
    expect(Math.max(...parPas)).toBeLessThanOrEqual(3);
    // les ventes sont étalées sur le mois, pas concentrées sur un pas
    expect(parPas.length).toBeGreaterThan(50);
  });

  it("au rythme réel (1 minute par pas, 44 580 pas en mars) : même résultat qu'en bloc", () => {
    const params = paramsNeutres(1);
    expect(pasDansLeMois(configTempsDepuis(params), MOIS)).toBe(44_580);
    const bloc = simulerMoisEntreprise(
      entrepriseDeTest(),
      { ...FLUX_VIDE, ...FIN_VIDE } as DonneesReellesMois,
      MARKET,
      params,
      G,
      MOIS,
    );
    const pas = jouerUnMois(entrepriseDeTest(), { params });
    expect(pas.ecrituresParPas).toHaveLength(44_580);
    expect(pas.cloture.entrepriseApres).toEqual(bloc.entrepriseApres);
    expect(soldesParCompte(pas.ecrituresDuMois)).toEqual(soldesParCompte(bloc.ecritures));
    // les ventes sont étalées : presque une par minute de jeu, pas de gros paquets
    const parPas = pas.ecrituresParPas.flatMap((e) => piecesDansLibelles(e, "Vente directe"));
    expect(Math.max(...parPas)).toBeLessThanOrEqual(2);
  });

  it("la marque s'érode de façon continue : même résultat qu'en bloc", () => {
    const params = PARAMS_REELS; // vraies décroissances
    const gros: Parametres = {
      ...params,
      taille_marche_mois_milieu: { ...params["taille_marche_mois_milieu"]!, valeur: 1500 },
      temps_minutes_reelles_par_pas: { ...params["temps_minutes_reelles_par_pas"]!, valeur: 60 },
    };
    const ent = entrepriseDeTest({ stocksFinis: [], catalogue: [] });
    const bloc = simulerMoisEntreprise(
      ent,
      { ...FLUX_VIDE, ...FIN_VIDE } as DonneesReellesMois,
      MARKET,
      gros,
      G,
      MOIS,
    );
    const pas = jouerUnMois(ent, { params: gros });
    expect(pas.cloture.entrepriseApres.marque.notoriete).toBeCloseTo(
      bloc.entrepriseApres.marque.notoriete,
      9,
    );
    expect(pas.cloture.entrepriseApres.marque.desirabilite).toBeCloseTo(
      bloc.entrepriseApres.marque.desirabilite,
      9,
    );
    for (const axe of ["luxe", "tendance", "ethique", "prixBas"] as const) {
      expect(pas.cloture.entrepriseApres.marque.image?.[axe] ?? 0).toBeCloseTo(
        bloc.entrepriseApres.marque.image?.[axe] ?? 0,
        9,
      );
    }
    expect(pas.cloture.entrepriseApres.marque.notoriete).toBeLessThan(50);
  });

  it("la notoriété éphémère des réseaux s'efface vite, et pareil en bloc ou pas à pas", () => {
    const params = PARAMS_REELS;
    const gros: Parametres = {
      ...params,
      taille_marche_mois_milieu: { ...params["taille_marche_mois_milieu"]!, valeur: 1500 },
      temps_minutes_reelles_par_pas: { ...params["temps_minutes_reelles_par_pas"]!, valeur: 60 },
    };
    const base = entrepriseDeTest({ stocksFinis: [], catalogue: [] });
    const ent = { ...base, marque: { ...base.marque, notoriete: 50, notorieteReseaux: 20 } };
    const sansReseaux = jouerUnMois(base, { params: gros }).cloture.entrepriseApres.marque;
    const bloc = simulerMoisEntreprise(ent, { ...FLUX_VIDE, ...FIN_VIDE } as DonneesReellesMois, MARKET, gros, G, MOIS);
    const pas = jouerUnMois(ent, { params: gros }).cloture.entrepriseApres.marque;
    expect(pas.notoriete).toBeCloseTo(bloc.entrepriseApres.marque.notoriete, 9);
    expect(pas.notorieteReseaux ?? 0).toBeCloseTo(bloc.entrepriseApres.marque.notorieteReseaux ?? 0, 9);
    // La réserve a fondu de plus de moitié, et la marque perd plus qu'une notoriété ordinaire.
    expect(pas.notorieteReseaux ?? 0).toBeLessThan(10);
    expect(pas.notoriete).toBeLessThan(sansReseaux.notoriete);
  });
});

// ---------------------------------------------------------------------------
// Entreprise créée en cours de mois
// ---------------------------------------------------------------------------

describe("simulerPas — une entreprise qui démarre en cours de mois", () => {
  const params = paramsNeutres();
  const mois = MOIS;

  function jouerDepuis(debut: number) {
    let ent = entrepriseDeTest();
    let cumul: CumulMois | null = cumulDemarrantAuPas(mois, ent.tresorerie, debut);
    const ecritures: EcritureComptable[][] = [];
    for (let i = debut; i < NB_PAS; i++) {
      const dernier = i === NB_PAS - 1;
      const r = simulerPas(ent, cumul, FLUX_VIDE, dernier ? FIN_VIDE : null, MARKET, params, G, mois, i);
      ent = r.entrepriseApres;
      cumul = r.cumul;
      ecritures.push([...r.ecrituresDuPas]);
    }
    return ecritures;
  }

  const piecesProduites = (ecr: readonly (readonly EcritureComptable[])[]) =>
    ecr.flat().filter((e) => e.libelle.startsWith("Production atelier"))
      .map((e) => Number(/×(\d+)/.exec(e.libelle)?.[1] ?? 0))
      .reduce((a, b) => a + b, 0);

  it("ne produit que la part du mois qui reste, sans rattrapage du début de mois", () => {
    const pleinMois = jouerDepuis(0);
    const demiMois = jouerDepuis(Math.floor(NB_PAS / 2));
    expect(piecesProduites(pleinMois)).toBe(60);
    expect(piecesProduites(demiMois)).toBe(30);
  });

  it("ne vend que la part du mois qui reste, sans rafale au premier pas", () => {
    const vendues = (ecr: readonly (readonly EcritureComptable[])[]) =>
      ecr.flatMap((e) => piecesDansLibelles(e, "Vente directe"));
    const plein = vendues(jouerDepuis(0)).reduce((a, b) => a + b, 0);
    const demi = vendues(jouerDepuis(Math.floor(NB_PAS / 2)));
    expect(demi.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(Math.floor(plein / 2) - 1);
    expect(demi.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(Math.ceil(plein / 2) + 1);
    expect(Math.max(...demi)).toBeLessThanOrEqual(3);
  });

  it("refuse un état de démarrage dont le compteur ne correspond pas au pas", () => {
    const cumul = cumulDemarrantAuPas(mois, entrepriseDeTest().tresorerie, 10);
    expect(() =>
      simulerPas(entrepriseDeTest(), cumul, FLUX_VIDE, null, MARKET, params, G, mois, 11),
    ).toThrow(/déjà/);
  });
});

// ---------------------------------------------------------------------------
// Bilan équilibré à chaque pas
// ---------------------------------------------------------------------------

describe("simulerPas — comptabilité", () => {
  it("le grand livre est équilibré après chaque pas, y compris le dernier", () => {
    const pas = jouerUnMois(entrepriseDeTest());
    const toutes: EcritureComptable[] = [];
    for (const ecritures of pas.ecrituresParPas) {
      toutes.push(...ecritures);
      let gl = planComptableV1();
      for (const e of toutes) gl = enregistrer(gl, e);
      expect(enEquilibre(gl)).toBe(true);
    }
    expect(toutes.length).toBe(pas.ecrituresDuMois.length);
  });

  it("la trésorerie affichée suit les écritures de banque (512) à chaque pas", () => {
    const depart = entrepriseDeTest();
    const pas = jouerUnMois(depart);
    let cumul512 = 0;
    pas.ecrituresParPas.forEach((ecritures, i) => {
      cumul512 += soldesParCompte(ecritures)["512"] ?? 0;
      expect(pas.entreprisesParPas[i]!.tresorerie).toBe(depart.tresorerie + cumul512);
    });
  });

  it("aucun stock n'est négatif à aucun pas", () => {
    const pas = jouerUnMois(
      entrepriseDeTest({
        stocksFinis: [{ produit: PRODUIT, quantite: 10, valeurTotale: centimes(15_000) }],
      }),
    );
    for (const e of pas.entreprisesParPas) {
      for (const s of e.stocksFinis) expect(s.quantite).toBeGreaterThanOrEqual(0);
      for (const s of e.stocksMatiere) expect(s.quantite).toBeGreaterThanOrEqual(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Flux à chaque pas, échéances en fin de mois
// ---------------------------------------------------------------------------

describe("simulerPas — flux à chaque pas, échéances en fin de mois", () => {
  const ECHEANCES = [
    "salaire_",
    "salaire_pmt_",
    "loyer_",
    "energie_",
    "amort_",
    "echeance_",
    "tva_declaration_",
  ];
  const estEcheance = (id: string) => ECHEANCES.some((p) => id.startsWith(p));

  it("salaires, loyer, énergie, amortissement, prêt et TVA ne tombent qu'au dernier pas", () => {
    const pas = jouerUnMois(entrepriseDeTest());
    for (let i = 0; i < NB_PAS - 1; i++) {
      const ids = pas.ecrituresParPas[i]!.map((e) => e.id);
      expect(ids.filter(estEcheance), `pas ${i}`).toEqual([]);
    }
    const idsFin = pas.ecrituresParPas[NB_PAS - 1]!.map((e) => e.id);
    for (const prefixe of ECHEANCES) {
      expect(
        idsFin.some((id) => id.startsWith(prefixe)),
        prefixe,
      ).toBe(true);
    }
  });

  it("l'ancienneté des salariés n'augmente qu'à la fin du mois", () => {
    const pas = jouerUnMois(entrepriseDeTest());
    expect(pas.entreprisesParPas[0]!.salaries[0]!.experienceMois).toBe(6);
    expect(pas.entreprisesParPas[NB_PAS - 2]!.salaries[0]!.experienceMois).toBe(6);
    expect(pas.entreprisesParPas[NB_PAS - 1]!.salaries[0]!.experienceMois).toBe(7);
  });

  it("le compteur de pièces vendues et le CA cumulé augmentent à chaque vente, sans double comptage à la clôture", () => {
    const depart = entrepriseDeTest({ cumulsEtape: { piecesVendues: 5, chiffreAffairesHt: centimes(1000) } });
    const pas = jouerUnMois(depart);
    const servi = (c: CumulMois | null) => Object.values(c?.serviParLigne ?? {}).reduce((s, q) => s + q, 0);
    const milieu = Math.floor(NB_PAS / 2);
    const cumulMilieu = pas.cumulsParPas[milieu]!;
    // En cours de mois : le compteur suit déjà les ventes enregistrées
    expect(servi(cumulMilieu)).toBeGreaterThan(0);
    expect(pas.entreprisesParPas[milieu]!.cumulsEtape).toEqual({
      piecesVendues: 5 + servi(cumulMilieu),
      chiffreAffairesHt: centimes(1000 + cumulMilieu.chiffreAffairesHt),
    });
    // À la clôture : exactement le total du mois, une seule fois
    const avantDernier = pas.cumulsParPas[NB_PAS - 2]!;
    const fin = pas.entreprisesParPas[NB_PAS - 1]!.cumulsEtape!;
    expect(fin.piecesVendues).toBeGreaterThanOrEqual(5 + servi(avantDernier));
    expect(fin.piecesVendues).toBeLessThan(5 + 2 * servi(avantDernier));
    const bloc = simulerMoisEntreprise(depart, { ...FLUX_VIDE, ...FIN_VIDE } as DonneesReellesMois, MARKET, paramsNeutres(), G, MOIS);
    expect(fin).toEqual(bloc.entrepriseApres.cumulsEtape);
  });

  it("le CA cumulé déduit les retours en ligne : il est égal au solde du compte 707 du mois", () => {
    const pas = jouerUnMois(entrepriseDeTest({ cumulsEtape: { piecesVendues: 0, chiffreAffairesHt: centimes(0) } }));
    const toutes = pas.ecrituresParPas.flat();
    // Le test n'a de sens que s'il y a eu des retours.
    expect(toutes.some((e) => e.id.startsWith("retour_"))).toBe(true);
    const solde707 = toutes
      .flatMap((e) => e.lignes)
      .filter((l) => l.compte === "707")
      .reduce((s, l) => s + (l.sens === "credit" ? l.montant : -l.montant), 0);
    expect(pas.entreprisesParPas[NB_PAS - 1]!.cumulsEtape!.chiffreAffairesHt).toBe(solde707);
  });

  it("la production et les ventes avancent pendant le mois", () => {
    const pas = jouerUnMois(entrepriseDeTest());
    const stockFini = (e: Entreprise) => e.stocksFinis.find((s) => s.produit === PRODUIT)!.quantite;
    const milieu = pas.entreprisesParPas[Math.floor(NB_PAS / 2)]!;
    const debut = entrepriseDeTest();
    expect(pas.entreprisesParPas[0]!.stocksMatiere[0]!.quantite).toBeLessThanOrEqual(1000);
    expect(milieu.stocksMatiere[0]!.quantite).toBeLessThan(debut.stocksMatiere[0]!.quantite);
    expect(milieu.stocksMatiere[0]!.quantite).toBeGreaterThan(
      pas.entreprisesParPas[NB_PAS - 1]!.stocksMatiere[0]!.quantite,
    );
    expect(stockFini(milieu)).not.toBe(stockFini(debut));
  });

  it("un événement daté (livraison de matière) se produit au pas prévu, pas avant", () => {
    const livraison = {
      id: "lm_pas70",
      matiere: MATIERE,
      quantite: 500,
      prixUnitaire: centimes(1500),
      modePaiement: "credit" as const,
    };
    const pas = jouerUnMois(entrepriseDeTest(), {
      fluxDuPas: (i) => (i === 70 ? { ...FLUX_VIDE, livraisonsMatiere: [livraison] } : FLUX_VIDE),
    });
    const idLivraison = `livraison_mat_${MOIS}_lm_pas70`;
    pas.ecrituresParPas.forEach((ecritures, i) => {
      const present = ecritures.some((e) => e.id === idLivraison);
      expect(present, `pas ${i}`).toBe(i === 70);
    });
    const qte = (i: number) => pas.entreprisesParPas[i]!.stocksMatiere[0]!.quantite;
    expect(qte(70)).toBeGreaterThan(qte(69));
  });

  it("une dépense marketing est comptée une seule fois, au pas où elle a lieu", () => {
    const pas = jouerUnMois(entrepriseDeTest(), {
      fluxDuPas: (i) =>
        i === 3
          ? {
              ...FLUX_VIDE,
              depensesMarketing: [{ id: "pub1", action: "publicite", montant: centimes(100_000) }],
            }
          : FLUX_VIDE,
    });
    const compte623 = pas.ecrituresParPas.map((e) => soldesParCompte(e)["623"] ?? 0);
    expect(compte623[3]).toBe(100_000);
    expect(compte623.reduce((a, b) => a + b, 0)).toBe(100_000);
  });
});

// ---------------------------------------------------------------------------
// Reprise, déterminisme, garde-fous
// ---------------------------------------------------------------------------

describe("simulerPas — reprise et garde-fous", () => {
  it("l'état du mois reste petit : il ne recopie pas les écritures déjà enregistrées", () => {
    const pas = jouerUnMois(entrepriseDeTest());
    const tailles = pas.cumulsParPas.filter((c): c is CumulMois => c !== null).map((c) => JSON.stringify(c).length);
    expect(Math.max(...tailles)).toBeLessThan(2_000);
    // et il ne grossit pas au fil du mois
    expect(tailles.at(-1)!).toBeLessThan(tailles[0]! * 2);
  });

  it("l'état qui passe par du JSON entre deux pas (comme en base) donne le même résultat", () => {
    const direct = jouerUnMois(entrepriseDeTest());
    const viaJson = jouerUnMois(entrepriseDeTest(), { viaJson: true });
    expect(viaJson.cloture).toEqual(direct.cloture);
    expect(viaJson.ecrituresParPas).toEqual(direct.ecrituresParPas);
  });

  it("même état et même graine donnent exactement le même résultat", () => {
    expect(jouerUnMois(entrepriseDeTest())).toEqual(jouerUnMois(entrepriseDeTest()));
  });

  it("une rupture de stock en début de mois fait perdre des ventes, et elles sont comptées", () => {
    const pas = jouerUnMois(
      entrepriseDeTest({
        stocksFinis: [{ produit: PRODUIT, quantite: 10, valeurTotale: centimes(15_000) }],
      }),
    );
    expect(pas.cloture.ventesPerdues.length).toBeGreaterThan(0);
    const perdue = pas.cloture.ventesPerdues[0]!;
    expect(perdue.quantiteServie).toBeLessThan(perdue.quantiteDemandee);
  });

  it("refuse de reprendre au milieu d'un mois sans l'état cumulé", () => {
    expect(() =>
      simulerPas(entrepriseDeTest(), null, FLUX_VIDE, null, MARKET, paramsNeutres(), G, MOIS, 5),
    ).toThrow(/cumul/);
  });

  it("refuse un état cumulé qui appartient à un autre mois", () => {
    const r = simulerPas(
      entrepriseDeTest(),
      null,
      FLUX_VIDE,
      null,
      MARKET,
      paramsNeutres(),
      G,
      MOIS,
      0,
    );
    expect(() =>
      simulerPas(r.entrepriseApres, r.cumul, FLUX_VIDE, null, MARKET, paramsNeutres(), G, moisJeu(MOIS + 1), 1),
    ).toThrow(/mois/);
  });

  it("refuse de rejouer un pas déjà traité, ou d'en sauter un", () => {
    const params = paramsNeutres();
    const p0 = simulerPas(entrepriseDeTest(), null, FLUX_VIDE, null, MARKET, params, G, MOIS, 0);
    const p1 = simulerPas(p0.entrepriseApres, p0.cumul, FLUX_VIDE, null, MARKET, params, G, MOIS, 1);
    // rejouer le pas 1 avec l'état déjà avancé
    expect(() =>
      simulerPas(p1.entrepriseApres, p1.cumul, FLUX_VIDE, null, MARKET, params, G, MOIS, 1),
    ).toThrow(/déjà/);
    // sauter le pas 2
    expect(() =>
      simulerPas(p1.entrepriseApres, p1.cumul, FLUX_VIDE, null, MARKET, params, G, MOIS, 3),
    ).toThrow(/pas/);
  });

  it("refuse de clôturer le mois sans les données de fin de mois", () => {
    expect(() =>
      simulerPas(
        entrepriseDeTest(),
        null,
        FLUX_VIDE,
        null,
        MARKET,
        paramsNeutres(),
        G,
        MOIS,
        NB_PAS - 1,
      ),
    ).toThrow();
  });

  it("refuse un index de pas hors du mois", () => {
    expect(() =>
      simulerPas(entrepriseDeTest(), null, FLUX_VIDE, null, MARKET, paramsNeutres(), G, MOIS, NB_PAS),
    ).toThrow(/pas/);
  });

  it("la trésorerie finale est le solde de départ plus tous les mouvements de banque du mois", () => {
    const depart = entrepriseDeTest();
    const pas = jouerUnMois(depart);
    expect(pas.cloture.entrepriseApres.tresorerie).toBe(
      depart.tresorerie + (soldesParCompte(pas.ecrituresDuMois)["512"] ?? 0),
    );
  });
});

// ---------------------------------------------------------------------------
// Vente aux revendeurs : prix saisi hors taxes, plus la TVA
// ---------------------------------------------------------------------------

describe("simulerPas — vente revendeur au prix HT saisi, plus la TVA", () => {
  // 10 pièces en stock, aucune production, vente directe fermée (prix 0) : la demande
  // des revendeurs (plusieurs centaines de pièces) écoule exactement les 10 pièces à 30 € HT.
  const depart = entrepriseDeTest({
    salaries: [],
    ateliers: [],
    prets: [],
    stocksMatiere: [],
    stocksFinis: [{ produit: PRODUIT, quantite: 10, valeurTotale: centimes(15_000) }],
    catalogue: [
      {
        produit: PRODUIT,
        qualiteVisee: 60,
        prix: { vente_directe: centimes(0), revendeur: centimes(3000) },
        productionMensuelleCible: 0,
      },
    ],
  });
  const m1 = jouerUnMois(depart, { mois: MOIS });
  const ventes = m1.ecrituresDuMois.filter((e) => e.libelle.startsWith("Vente revendeur"));
  const soldesVentes = soldesParCompte(ventes);

  it("30,00 € HT × 10 pièces : 707 = 300,00 €, 44571 = 60,00 €, 411 = 360,00 €", () => {
    expect(piecesDansLibelles(ventes, "Vente revendeur").reduce((a, b) => a + b, 0)).toBe(10);
    expect(-(soldesVentes["707"] ?? 0)).toBe(30_000);
    expect(-(soldesVentes["44571"] ?? 0)).toBe(6_000);
    expect(soldesVentes["411"]).toBe(36_000);
    // Coût de revient au coût moyen : 10 × 15 € sortis du stock (7135 / 35)
    expect(soldesVentes["7135"]).toBe(15_000);
    expect(soldesVentes["35"]).toBe(-15_000);
  });

  it("le chiffre d'affaires HT compté pour les étapes est le prix saisi, sans retirer de TVA", () => {
    expect(m1.cloture.entrepriseApres.cumulsEtape?.chiffreAffairesHt).toBe(30_000);
  });

  it("la TVA collectée sur la vente revendeur est déclarée à la clôture du mois (44571 → 44551)", () => {
    const declaration = m1.ecrituresDuMois.find((e) => e.id.startsWith("tva_declaration_"));
    expect(declaration?.lignes).toContainEqual({ compte: "44551", sens: "credit", montant: 6_000 });
  });

  it("le revendeur paie 360,00 € TTC au premier pas du mois M+2 (512 / 411), et 411 revient à zéro", () => {
    // Comme le serveur (chargerCreances) : solde 411 de chaque écriture de vente du mois MOIS.
    const creances = ventes
      .map((e) => ({
        ecritureId: e.id,
        montant: centimes(e.lignes.filter((l) => l.compte === "411").reduce((s, l) => s + l.montant, 0)),
      }))
      .filter((c) => c.montant > 0);
    const m2 = jouerUnMois(m1.cloture.entrepriseApres, { mois: moisJeu(MOIS + 1) });
    const m3 = jouerUnMois(m2.cloture.entrepriseApres, {
      mois: moisJeu(MOIS + 2),
      fluxDuPas: (i) => (i === 0 ? { ...FLUX_VIDE, creancesAEncaisser: creances } : FLUX_VIDE),
    });
    const encaissements = m3.ecrituresParPas[0]!.filter((e) => e.id.startsWith("encaissement_"));
    expect(soldesParCompte(encaissements)).toEqual({ "512": 36_000, "411": -36_000 });
    const tout = [...m1.ecrituresDuMois, ...m2.ecrituresDuMois, ...m3.ecrituresDuMois];
    expect(soldesParCompte(tout)["411"]).toBe(0);
    let gl = planComptableV1();
    for (const e of tout) gl = enregistrer(gl, e);
    expect(enEquilibre(gl)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Écritures passées par une route pendant le mois (publicité 623, par exemple)
// ---------------------------------------------------------------------------

describe("simulerPas — une dépense passée par une route en cours de mois", () => {
  // Le serveur recharge la trésorerie depuis la base à chaque lot : une écriture passée par une
  // route (623 / 512) la fait baisser. La clôture part de cette trésorerie courante (celle de
  // l'entreprise après les pas), et non plus de la trésorerie de début de mois plus les seuls pas :
  // agios, compteur de découvert, seuil d'étape et message de clôture voient donc la dépense.

  /** Joue un mois pas à pas ; à mi-mois, la « base » rend une trésorerie baissée de `depense`. */
  function moisAvecDepenseDeRoute(depense: number, depart: Entreprise = entrepriseDeTest()) {
    const params = paramsNeutres();
    const nbPas = pasDansLeMois(configTempsDepuis(params), MOIS);
    let ent = depart;
    let cumul: CumulMois | null = null;
    const ecritures: EcritureComptable[] = [];
    let cloture: ResultatClotureEntreprise | null = null;
    for (let i = 0; i < nbPas; i++) {
      if (i === Math.floor(nbPas / 2)) ent = { ...ent, tresorerie: centimes(ent.tresorerie - depense) };
      const r = simulerPas(ent, cumul, FLUX_VIDE, i === nbPas - 1 ? FIN_VIDE : null, MARKET, params, G, MOIS, i);
      ent = r.entrepriseApres;
      cumul = r.cumul;
      ecritures.push(...r.ecrituresDuPas);
      if (r.cloture) cloture = r.cloture;
    }
    return { depart, ecritures, cloture: cloture! };
  }

  it("la trésorerie de clôture compte une publicité de 500 € payée par la route", () => {
    const { depart, ecritures, cloture } = moisAvecDepenseDeRoute(50_000);
    expect(cloture.entrepriseApres.tresorerie).toBe(
      depart.tresorerie - 50_000 + (soldesParCompte(ecritures)["512"] ?? 0),
    );
  });

  it("une publicité qui fait passer la banque sous zéro déclenche agios et compteur de découvert", () => {
    // 100 000 € de publicité pour 50 000 € en banque : le mois finit à découvert.
    const { depart, ecritures, cloture } = moisAvecDepenseDeRoute(10_000_000);
    const fin = depart.tresorerie - 10_000_000 + (soldesParCompte(ecritures)["512"] ?? 0);
    expect(fin).toBeLessThan(0);
    expect(cloture.entrepriseApres.tresorerie).toBe(fin);

    const agios = ecritures.find((e) => e.id === `agios_${MOIS}_ent_a`);
    expect(agios).toBeDefined();
    const montantAgios = agios!.lignes.find((l) => l.compte === "661")!.montant;
    // Agios sur le découvert d'avant agios (la trésorerie finale les inclut déjà).
    expect(montantAgios).toBe(Math.round((Math.abs(fin + montantAgios) * 0.15) / 12));
    expect(cloture.moisDecouvertConsecutifsApres).toBe(1);

    const message = cloture.explications.find((x) => x.cle === "tresorerie")!.message;
    expect(message).toContain(eurosTexte(centimes(fin)));
  });

  it("sans dépense de route, le résultat est inchangé (trésorerie = départ + mouvements 512)", () => {
    const { depart, ecritures, cloture } = moisAvecDepenseDeRoute(0);
    expect(cloture.entrepriseApres.tresorerie).toBe(
      depart.tresorerie + (soldesParCompte(ecritures)["512"] ?? 0),
    );
  });
});

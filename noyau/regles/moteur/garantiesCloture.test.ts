import { chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import type { EcritureComptable } from "../comptabilite/types.js";
import type { Entreprise, Pret } from "../types/entreprise.js";
import { centimes, idEntreprise, idPret, moisJeu } from "../types/primitifs.js";
import { cloturerMois } from "./cloture.js";
import { cumulVide, type DonneesFinMois } from "./donneesMois.js";

// Fusion B + D à la clôture du mois : covenants vérifiés à partir de la base fournie par le
// stockage (baseCovenants), puis sûretés appelées pour un prêt déchu. Chaque écriture est
// équilibrée ; le prêteur ne vide jamais le compte sous zéro.

const PARAMS = chargerParametresV1();
const MOIS = moisJeu(30);

function pret(o: Partial<Pret> = {}): Pret {
  return {
    id: idPret("p1"),
    objet: "tresorerie",
    capitalInitial: centimes(2_000_000),
    capitalRestant: centimes(1_500_000),
    tauxAnnuel: 0.06,
    dureeTotaleMois: 24,
    moisDebut: moisJeu(20),
    ...o,
  };
}

function entreprise(o: Partial<Entreprise> = {}): Entreprise {
  return {
    id: idEntreprise("ent_g"),
    nom: "Garanties SAS",
    gamme: "milieu",
    etape: 1,
    proprietaire: { type: "pnj" },
    statut: "active",
    tresorerie: centimes(400_000),
    stocksMatiere: [],
    stocksFinis: [],
    salaries: [],
    ateliers: [],
    marque: { notoriete: 50, desirabilite: 50 },
    prets: [pret()],
    catalogue: [],
    ...o,
  };
}

const equilibree = (e: EcritureComptable) =>
  e.lignes.filter((l) => l.sens === "debit").reduce((t, l) => t + l.montant, 0) ===
  e.lignes.filter((l) => l.sens === "credit").reduce((t, l) => t + l.montant, 0);

const fin = (o: Partial<DonneesFinMois> = {}): DonneesFinMois => ({
  tvaAPayerCeMois: centimes(0),
  moisDecouvertConsecutifs: 0,
  ...o,
});

describe("clôture : covenants et appel des sûretés (fusion B + D)", () => {
  it("un covenant de trésorerie manqué : avertissement le premier mois, constat rendu pour la base", () => {
    const e = entreprise({ prets: [pret({ covenants: [{ type: "tresorerie_min", seuil: 1_000_000 }] })] });
    const r = cloturerMois(
      e,
      cumulVide(MOIS, e.tresorerie),
      fin({ baseCovenants: { fondsPropresAvantMois: 3_000_000, ebeMoisClos: 500_000, nbMoisClos: 5 } }),
      PARAMS,
      MOIS,
    );
    expect(r.prets?.garanties?.constatsCovenants).toEqual([
      expect.objectContaining({ pretId: "p1", type: "tresorerie_min", statut: "manque", consequence: "avertissement" }),
    ]);
    expect(r.entrepriseApres.prets[0]!.manquementsCovenants).toBe(1);
    expect(r.prets?.evenements.map((x) => x.type)).toContain("covenant_avertissement");
    expect(r.entrepriseApres.statut).toBe("active");
  });

  it("sans base de covenants : rien n'est vérifié", () => {
    const e = entreprise({ prets: [pret({ covenants: [{ type: "tresorerie_min", seuil: 1_000_000 }] })] });
    const r = cloturerMois(e, cumulVide(MOIS, e.tresorerie), fin(), PARAMS, MOIS);
    expect(r.prets?.garanties?.constatsCovenants).toEqual([]);
  });

  it("deuxième mois manqué : déchéance, prélèvement plafonné à la trésorerie, caution appelée", () => {
    const e = entreprise({
      prets: [
        pret({
          covenants: [{ type: "tresorerie_min", seuil: 1_000_000 }],
          manquementsCovenants: 1,
          suretes: [
            { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(500_000), cout: centimes(0) },
          ],
        }),
      ],
    });
    const r = cloturerMois(
      e,
      cumulVide(MOIS, e.tresorerie),
      fin({ baseCovenants: { fondsPropresAvantMois: 3_000_000, ebeMoisClos: 500_000, nbMoisClos: 5 } }),
      PARAMS,
      MOIS,
    );
    for (const ec of r.ecritures) expect(equilibree(ec)).toBe(true);
    const dechu = r.prets!.pretsDechus[0]!;
    expect(dechu.motif).toBe("covenants");
    // L'échéance du mois est d'abord payée (≈ 665 €), puis le prêteur prend le reste du compte.
    expect(r.entrepriseApres.tresorerie).toBe(0);
    expect(dechu.resteDuApresSuretes).toBe(dechu.resteDu - 500_000);
    expect(r.prets?.garanties?.appelsSuretes).toEqual([
      expect.objectContaining({ pretId: "p1", type: "caution_dirigeant", montantImpute: 500_000 }),
    ]);
    expect(r.entrepriseApres.prets[0]!.dechuAuMois).toBe(MOIS);
    expect(r.entrepriseApres.statut).toBe("en_difficulte");
    expect(r.ecritures.some((x) => x.id.startsWith("appel_"))).toBe(true);
  });

  it("déchéance entièrement couverte par la caution : prêt soldé, l'entreprise reste active", () => {
    const e = entreprise({
      tresorerie: centimes(-1_000_000),
      prets: [
        pret({
          capitalInitial: centimes(300_000),
          capitalRestant: centimes(300_000),
          moisDebut: moisJeu(MOIS - 1),
          incidents: 2,
          suretes: [
            { type: "caution_dirigeant", obligatoire: true, baisseTaux: 0, montantCouvert: centimes(1_000_000), cout: centimes(0) },
          ],
        }),
      ],
    });
    const r = cloturerMois(e, cumulVide(MOIS, e.tresorerie), fin({ moisDecouvertConsecutifs: 0 }), PARAMS, MOIS);
    for (const ec of r.ecritures) expect(equilibree(ec)).toBe(true);
    const dechu = r.prets!.pretsDechus[0]!;
    expect(dechu.motif).toBe("impayes");
    expect(dechu.preleve).toBe(0);
    expect(dechu.resteDuApresSuretes).toBe(0);
    expect(r.entrepriseApres.prets[0]!.capitalRestant).toBe(0);
    // Le découvert (1 mois) seul ne suffit pas à mettre l'entreprise en difficulté.
    expect(r.entrepriseApres.statut).toBe("active");
  });
});

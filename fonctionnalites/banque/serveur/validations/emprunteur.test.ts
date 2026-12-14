import { describe, expect, it } from "vitest";
import {
  demandeDepuisLigne,
  echeancesMensuellesDepuis,
  historiquesDepuisPrets,
  incidentsDepuisPrets,
  lireCorpsNegociation,
  lireCorpsSignature,
  preteursV1,
  reglesOffresV1,
} from "./emprunteur.js";

describe("lecture côté serveur des offres (chantier C)", () => {
  it("charge les règles et les prêteurs (cinq actifs, le fonds de dette gardé pour les prêts signés)", () => {
    expect(preteursV1()).toHaveLength(6);
    expect(preteursV1().filter((p) => p.actif !== false)).toHaveLength(5);
    expect(reglesOffresV1().validiteHeures).toBeGreaterThan(0);
  });

  it("échéances en cours : la prochaine échéance à venir de chaque prêt actif", () => {
    const prets = [
      { id: "a", statut: "actif" },
      { id: "b", statut: "actif" },
      { id: "c", statut: "solde" },
    ];
    const echeances = [
      { loan_id: "a", numero: 3, mensualite_centimes: 50_000, statut: "a_venir" },
      { loan_id: "a", numero: 2, mensualite_centimes: 40_000, statut: "a_venir" },
      { loan_id: "a", numero: 1, mensualite_centimes: 99_999, statut: "payee" },
      { loan_id: "b", numero: 7, mensualite_centimes: 12_000, statut: "a_venir" },
      { loan_id: "c", numero: 9, mensualite_centimes: 77_777, statut: "a_venir" },
    ];
    expect(echeancesMensuellesDepuis(prets, echeances)).toBe(40_000 + 12_000);
    expect(echeancesMensuellesDepuis([], echeances)).toBe(0);
  });

  it("historique par prêteur : prêts signés et échéances payées, prêts d'avant 0048 ignorés", () => {
    const h = historiquesDepuisPrets(
      [
        { id: "p1", capital_restant_centimes: 0, statut: "solde", preteur_id: "credit_vallee" },
        { id: "p2", capital_restant_centimes: 100, statut: "actif", preteur_id: "credit_vallee" },
        { id: "p3", capital_restant_centimes: 100, statut: "actif", preteur_id: "fonds_meridien" },
        { id: "ancien", capital_restant_centimes: 100, statut: "actif" },
      ],
      [{ loan_id: "p1" }, { loan_id: "p1" }, { loan_id: "p2" }, { loan_id: "ancien" }],
    );
    expect(h).toEqual([
      { preteurId: "credit_vallee", prets: 2, echeancesPayees: 3, incidents: 0 },
      { preteurId: "fonds_meridien", prets: 1, echeancesPayees: 0, incidents: 0 },
    ]);
  });

  it("fusion B + C : les impayés (loans.incidents) comptent pour la note et pour chaque prêteur", () => {
    const prets = [
      { id: "p1", capital_restant_centimes: 100, statut: "actif", preteur_id: "credit_vallee", incidents: 2 },
      { id: "p2", capital_restant_centimes: 100, statut: "actif", preteur_id: "fonds_meridien", incidents: null },
      { id: "ancien", capital_restant_centimes: 100, statut: "actif", incidents: 1 },
    ];
    expect(incidentsDepuisPrets(prets)).toBe(3);
    expect(historiquesDepuisPrets(prets, [])).toEqual([
      { preteurId: "credit_vallee", prets: 1, echeancesPayees: 0, incidents: 2 },
      { preteurId: "fonds_meridien", prets: 1, echeancesPayees: 0, incidents: 0 },
    ]);
  });

  it("lit une demande enregistrée et ses négociations, rejette une ligne illisible", () => {
    const d = demandeDepuisLigne({
      id: "d1",
      objet: "equipement",
      mode: "in_fine",
      montant_centimes: "2000000",
      duree_mois: 36,
      cree_le: "2026-12-09T10:00:00Z",
      expire_le: "2026-12-12T10:00:00Z",
      negociations: { fonds_meridien: { levier: "taux", reussi: true, chances: 0.5, message: "ok" }, bidon: { levier: "x" } },
    });
    expect(d).toMatchObject({ id: "d1", objet: "equipement", mode: "in_fine", montant: 2_000_000, dureeMois: 36 });
    expect(Object.keys(d!.negociations)).toEqual(["fonds_meridien"]);
    expect(demandeDepuisLigne({ objet: "voiture" })).toBeNull();
    expect(demandeDepuisLigne(null)).toBeNull();
  });

  it("corps des actions : n'accepte que demande, prêteur, levier et sûretés (jamais de taux venu du navigateur)", () => {
    expect(lireCorpsNegociation({ demandeId: "d", preteurId: "p", levier: "taux" })).toEqual({ demandeId: "d", preteurId: "p", levier: "taux" });
    expect(lireCorpsNegociation({ demandeId: "d", preteurId: "p", levier: "frais" })).toBeNull();
    expect(lireCorpsSignature({ demandeId: "d", preteurId: "p", tauxAnnuel: 0, suretesChoisies: ["a", "a"] })).toEqual({
      demandeId: "d",
      preteurId: "p",
      suretesChoisies: ["a"],
    });
    expect(lireCorpsSignature({ demandeId: "d", preteurId: "p", suretesChoisies: "a" })).toBeNull();
    expect(lireCorpsSignature(null)).toBeNull();
  });
});

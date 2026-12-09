import { describe, expect, it } from "vitest";
import { instantDuJeuDette, pretsDepuisLignes } from "./lireDette.js";

describe("pretsDepuisLignes", () => {
  it("convertit les montants (texte ou nombre), le statut, l'objet et range les échéances par prêt", () => {
    const prets = pretsDepuisLignes(
      [
        {
          id: "a",
          objet: "equipement",
          statut: "actif",
          capital_initial_centimes: "1000000",
          capital_restant_centimes: 900000,
          taux_annuel: "0.05",
          duree_mois: 12,
          mois_jeu_debut: 24322,
        },
        {
          id: "b",
          objet: "inconnu",
          statut: "bizarre",
          capital_initial_centimes: 500,
          capital_restant_centimes: 0,
          taux_annuel: 0,
          duree_mois: 1,
          mois_jeu_debut: null,
        },
      ],
      [
        {
          loan_id: "a",
          numero: 1,
          mois_jeu: 24323,
          mensualite_centimes: "85607",
          interets_centimes: 4167,
          amortissement_centimes: 81440,
          capital_restant_apres_centimes: 918560,
          statut: "payee",
        },
        {
          loan_id: "a",
          numero: 2,
          mois_jeu: null,
          mensualite_centimes: 85607,
          interets_centimes: 3827,
          amortissement_centimes: 81780,
          capital_restant_apres_centimes: 836780,
          statut: "a_venir",
        },
      ],
    );
    expect(prets[0]).toMatchObject({ id: "a", objet: "equipement", statut: "actif", capitalInitial: 1_000_000, tauxAnnuel: 0.05, moisDebut: 24322 });
    expect(prets[0]!.echeances).toHaveLength(2);
    expect(prets[0]!.echeances[0]).toMatchObject({ mensualite: 85_607, payee: true, mois: 24323 });
    expect(prets[0]!.echeances[1]).toMatchObject({ payee: false, mois: null });
    expect(prets[1]).toMatchObject({ objet: null, statut: "solde", echeances: [] });
  });
});

describe("instantDuJeuDette", () => {
  it("heure réelle en production, en avance quand debut_reel a été reculé", () => {
    const maintenant = Date.UTC(2026, 11, 9, 12);
    expect(instantDuJeuDette(maintenant, null)).toBe(maintenant);
    expect(instantDuJeuDette(maintenant, "1970-01-01T00:00:00Z")).toBe(maintenant);
    expect(instantDuJeuDette(maintenant, "1969-12-31T00:00:00Z")).toBe(maintenant + 86_400_000);
    // ancien départ du monde (date récente) : instant réel
    expect(instantDuJeuDette(maintenant, "2026-11-26T00:00:00Z")).toBe(maintenant);
  });
});

import { readFileSync } from "node:fs";
import { centimes, idEntreprise, type Entreprise } from "@kapital/engine";
import { describe, expect, it } from "vitest";
import type { ResultatLotAEnregistrer } from "../avance/port.js";
import { chargeUtileDepuisLot } from "../avance/stockageSupabase.js";

/** Contrôle statique (la base n'est pas exécutée en test) de la migration 0048 (disponibilité). */
const dossier = new URL("../../../supabase/migrations/", import.meta.url);
const lire = (nom: string) => readFileSync(new URL(nom, dossier), "utf8");
const sansCommentaires = (sql: string) =>
  sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
const espaces = (s: string) => s.replace(/\s+/g, " ").trim();

function fonction(source: string, nom: string): string {
  const debut = source.indexOf(`create or replace function public.${nom}(`);
  expect(debut).toBeGreaterThanOrEqual(0);
  return source.slice(debut, source.indexOf("$$;", debut));
}

const code = sansCommentaires(lire("0048_disponibilite.sql"));
const dispo = { mois: 3, produits: { tshirt: { demandees: 10, servies: 5, moisRupture: 1 } } };

function lot(marque: Entreprise["marque"], cloture: boolean): ResultatLotAEnregistrer {
  const entreprise = {
    id: idEntreprise("e"),
    stocksMatiere: [],
    stocksFinis: [],
    prets: [],
    marque,
    statut: "active",
    etape: 0,
    tresorerie: centimes(0),
  } as unknown as Entreprise;
  return {
    entreprise,
    ecritures: [],
    echeancesPayees: [],
    commandesMatiereLivrees: [],
    ordresFaconnierLivres: [],
    moisDecouvertConsecutifs: cloture ? 0 : null,
    cumul: null,
    finDuLotMs: 0,
  };
}

describe("migration 0048 : disponibilité", () => {
  it("ajoute la colonne disponibilite (jsonb) à brand_state", () => {
    expect(code).toContain("alter table public.brand_state add column if not exists disponibilite jsonb;");
  });

  it("appliquer_pas_entreprise enregistre la disponibilité, et garde l'ancienne sinon", () => {
    const f = espaces(fonction(code, "appliquer_pas_entreprise"));
    expect(f).toContain(
      "insert into public.brand_state (company_id, notoriete, desirabilite, image, disponibilite, mise_a_jour_le)",
    );
    expect(f).toContain("disponibilite = coalesce(excluded.disponibilite, public.brand_state.disponibilite)");
    expect(f).toContain("image = coalesce(excluded.image, public.brand_state.image)");
  });

  it("hors bloc « Marque », appliquer_pas_entreprise est identique à la version de 0047", () => {
    const sansMarque = (f: string) => {
      const debut = f.indexOf("if jsonb_typeof(v_etat->'marque') = 'object' then");
      const fin = f.indexOf("end if;", debut);
      return espaces(f.slice(0, debut) + f.slice(fin));
    };
    const avant = sansMarque(fonction(sansCommentaires(lire("0047_image_marque.sql")), "appliquer_pas_entreprise"));
    const apres = sansMarque(fonction(code, "appliquer_pas_entreprise"));
    expect(apres).toBe(avant);
    expect(espaces(code)).toContain(
      "grant execute on function public.appliquer_pas_entreprise(uuid, integer, jsonb, integer) to service_role;",
    );
  });

  it("la charge utile porte la disponibilité seulement quand le lot clôt un mois", () => {
    expect(chargeUtileDepuisLot(lot({ notoriete: 1, desirabilite: 2, disponibilite: dispo }, true)).marque).toEqual({
      notoriete: 1,
      desirabilite: 2,
      disponibilite: dispo,
    });
    expect(chargeUtileDepuisLot(lot({ notoriete: 1, desirabilite: 2, disponibilite: dispo }, false)).marque).toEqual({
      notoriete: 1,
      desirabilite: 2,
    });
  });
});

import { readFileSync } from "node:fs";
import { centimes, idEntreprise, type Entreprise } from "@kapital/engine";
import { describe, expect, it } from "vitest";
import type { ResultatLotAEnregistrer } from "../avance/port.js";
import { chargeUtileDepuisLot } from "../avance/stockageSupabase.js";

/** Contrôle statique (la base n'est pas exécutée en test) de la migration 0050 (réseaux sociaux). */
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

const code = sansCommentaires(lire("0050_reseaux_sociaux.sql"));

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

describe("migration 0050 : réseaux sociaux", () => {
  it("ajoute la colonne notoriete_reseaux à brand_state", () => {
    expect(code).toContain("alter table public.brand_state add column if not exists notoriete_reseaux numeric default 0;");
  });

  it("appliquer_pas_entreprise enregistre la notoriété éphémère, et garde l'ancienne sinon", () => {
    const f = espaces(fonction(code, "appliquer_pas_entreprise"));
    expect(f).toContain(
      "insert into public.brand_state (company_id, notoriete, desirabilite, image, disponibilite, notoriete_reseaux, mise_a_jour_le)",
    );
    expect(f).toContain("notoriete_reseaux = coalesce(excluded.notoriete_reseaux, public.brand_state.notoriete_reseaux)");
    expect(f).toContain("disponibilite = coalesce(excluded.disponibilite, public.brand_state.disponibilite)");
    expect(f).toContain("image = coalesce(excluded.image, public.brand_state.image)");
  });

  it("hors bloc « Marque », appliquer_pas_entreprise est identique à la version de 0048", () => {
    const sansMarque = (f: string) => {
      const debut = f.indexOf("if jsonb_typeof(v_etat->'marque') = 'object' then");
      const fin = f.indexOf("end if;", debut);
      return espaces(f.slice(0, debut) + f.slice(fin));
    };
    const avant = sansMarque(fonction(sansCommentaires(lire("0048_disponibilite.sql")), "appliquer_pas_entreprise"));
    const apres = sansMarque(fonction(code, "appliquer_pas_entreprise"));
    expect(apres).toBe(avant);
    expect(espaces(code)).toContain(
      "grant execute on function public.appliquer_pas_entreprise(uuid, integer, jsonb, integer) to service_role;",
    );
  });

  it("la charge utile porte la notoriété éphémère seulement quand la marque en a une", () => {
    expect(chargeUtileDepuisLot(lot({ notoriete: 30, desirabilite: 2, notorieteReseaux: 4 }, false)).marque).toEqual({
      notoriete: 30,
      desirabilite: 2,
      notoriete_reseaux: 4,
    });
    expect(chargeUtileDepuisLot(lot({ notoriete: 30, desirabilite: 2 }, false)).marque).toEqual({
      notoriete: 30,
      desirabilite: 2,
    });
  });
});

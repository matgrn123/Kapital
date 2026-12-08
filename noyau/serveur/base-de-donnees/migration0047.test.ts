import { readFileSync } from "node:fs";
import { centimes, idEntreprise, imageDepuisDonnees, type Entreprise } from "@kapital/engine";
import { describe, expect, it } from "vitest";
import type { ResultatLotAEnregistrer } from "../avance/port.js";
import { chargeUtileDepuisLot } from "../avance/stockageSupabase.js";

/** Contrôle statique (la base n'est pas exécutée en test) de la migration 0047 (image perçue). */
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

const code = sansCommentaires(lire("0047_image_marque.sql"));

function lot(marque: Entreprise["marque"]): ResultatLotAEnregistrer {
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
    moisDecouvertConsecutifs: null,
    cumul: null,
    finDuLotMs: 0,
  };
}

describe("migration 0047 : image perçue de la marque", () => {
  it("ajoute la colonne image (jsonb) à brand_state", () => {
    expect(code).toContain("alter table public.brand_state add column if not exists image jsonb;");
  });

  it("appliquer_pas_entreprise enregistre l'image, et garde l'ancienne si la charge utile n'en a pas", () => {
    const f = espaces(fonction(code, "appliquer_pas_entreprise"));
    expect(f).toContain("insert into public.brand_state (company_id, notoriete, desirabilite, image, mise_a_jour_le)");
    expect(f).toContain("image = coalesce(excluded.image, public.brand_state.image)");
  });

  it("hors bloc « Marque », appliquer_pas_entreprise est identique à la version de 0045", () => {
    const sansMarque = (f: string) => {
      const debut = f.indexOf("if jsonb_typeof(v_etat->'marque') = 'object' then");
      const fin = f.indexOf("end if;", debut);
      return espaces(f.slice(0, debut) + f.slice(fin));
    };
    const avant = sansMarque(fonction(sansCommentaires(lire("0045_travaux_instantanes.sql")), "appliquer_pas_entreprise"));
    const apres = sansMarque(fonction(code, "appliquer_pas_entreprise"));
    expect(apres).toBe(avant);
    expect(espaces(code)).toContain(
      "grant execute on function public.appliquer_pas_entreprise(uuid, integer, jsonb, integer) to service_role;",
    );
  });

  it("la charge utile porte l'image seulement quand la marque en a une", () => {
    const image = { luxe: 10, tendance: 20, ethique: 0, prixBas: 30 };
    const avec = chargeUtileDepuisLot(lot({ notoriete: 1, desirabilite: 2, image }));
    expect(avec.marque).toEqual({ notoriete: 1, desirabilite: 2, image });
    const sans = chargeUtileDepuisLot(lot({ notoriete: 1, desirabilite: 2 }));
    expect(sans.marque).toEqual({ notoriete: 1, desirabilite: 2 });
  });

  it("lit l'image en base seulement si ses quatre axes sont des nombres", () => {
    expect(imageDepuisDonnees({ luxe: 1, tendance: 2, ethique: 3, prixBas: 4 })).toEqual({ luxe: 1, tendance: 2, ethique: 3, prixBas: 4 });
    expect(imageDepuisDonnees(null)).toBeUndefined();
    expect(imageDepuisDonnees({ luxe: 1 })).toBeUndefined();
  });
});

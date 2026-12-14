import { readFileSync } from "node:fs";
import { MODULE_POSE_A_LA_SIGNATURE } from "@kapital/engine";
import { describe, expect, it } from "vitest";

/** Contrôle statique (la base n'est pas exécutée en test) de la migration 0051 (Locaux : catalogue complet). */
const sql = readFileSync(new URL("../../../supabase/migrations/0051_locaux_catalogue.sql", import.meta.url), "utf8");

/** Le SQL sans les commentaires. */
const code = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");

/** Le corps d'une fonction créée par cette migration (la 16 ou 23 arguments : on la repère par un argument propre). */
function fonction(nom: string, argumentPropre: string): string {
  const debut = [...code.matchAll(new RegExp(`create or replace function public\\.${nom}\\(`, "g"))]
    .map((m) => m.index!)
    .find((i) => code.slice(i, code.indexOf("returns uuid", i)).includes(argumentPropre));
  expect(debut, `${nom} avec ${argumentPropre}`).toBeDefined();
  const fin = code.indexOf("$$;", debut!);
  return code.slice(debut!, fin);
}

describe("migration 0051 : workshops (catégorie, ville, caution, aménagement, frais)", () => {
  it("ajoute les colonnes, rejouable, avec leurs contraintes", () => {
    expect(code).toMatch(/add column if not exists categorie text not null default 'atelier'/);
    expect(code).toMatch(/check \(categorie in \('atelier', 'usine', 'bureau'\)\)/);
    expect(code).toMatch(/add column if not exists ville text not null default 'petite'/);
    expect(code).toMatch(/check \(ville in \('petite', 'grande'\)\)/);
    for (const colonne of ["caution_bancaire_centimes", "amenagement_centimes", "frais_acquisition_centimes"]) {
      expect(code).toMatch(new RegExp(`add column if not exists ${colonne} bigint not null default 0 check \\(${colonne} >= 0\\)`));
    }
  });

  it("range les anciens locaux : bâtiment manquant = petit atelier, bâtiment industriel = usine", () => {
    expect(code).toContain("update public.workshops set batiment_id = 'petit_atelier' where batiment_id is null;");
    expect(code).toContain("update public.workshops set categorie = 'usine' where batiment_id = 'batiment_industriel';");
  });

  it("ne touche ni points_de_vente, ni appliquer_pas_entreprise, ni la banque", () => {
    expect(code).not.toContain("points_de_vente");
    expect(code).not.toContain("appliquer_pas_entreprise");
    expect(code).not.toContain("public.loans");
  });
});

describe("migration 0051 : signer_bail avec caution et aménagement", () => {
  const f = fonction("signer_bail", "p_caution_centimes");

  it("garde l'ancienne signature (le code d'avant la bascule l'appelle encore) et ajoute la nouvelle", () => {
    expect(code).not.toMatch(/drop function[^;]*signer_bail/);
    expect(f).toContain("p_categorie text,");
    expect(f).toContain("p_ville text,");
    expect(f).toContain("p_amenagement_centimes bigint,");
    for (const g of ["p_largeur_grille", "p_hauteur_grille", "p_entree_x", "p_entree_y"]) expect(f).toContain(`${g} integer`);
    expect(code).toMatch(
      /grant execute on function public\.signer_bail\(uuid, text, integer, bigint, bigint, bigint, integer, integer, text, text, bigint, bigint, integer, integer, integer, integer\)\s*to service_role/,
    );
    expect(code).toMatch(
      /revoke all on function public\.signer_bail\(uuid, text, integer, bigint, bigint, bigint, integer, integer, text, text, bigint, bigint, integer, integer, integer, integer\)\s*from public, anon, authenticated/,
    );
  });

  it("refuse une catégorie, une ville ou une grille invalide, et des postes dans un bureau", () => {
    expect(f).toContain("p_categorie not in ('atelier', 'usine', 'bureau')");
    expect(f).toContain("p_ville not in ('petite', 'grande')");
    expect(f).toContain("p_entree_x >= p_largeur_grille");
    expect(f).toContain("p_categorie = 'bureau' and p_nombre_machines > 0");
  });

  it("enregistre le local avec sa catégorie, sa ville, sa caution, son aménagement et sa grille", () => {
    expect(f).toContain("insert into public.workshops");
    for (const c of ["categorie", "ville", "caution_bancaire_centimes", "amenagement_centimes", "largeur_grille", "hauteur_grille", "entree_x", "entree_y"]) {
      expect(f).toContain(c);
    }
    expect(f).toContain("returning id into v_workshop_id;");
  });

  it("revérifie la trésorerie sous verrou : dépôt + caution + aménagement", () => {
    expect(f).toContain("for update;");
    expect(f).toContain("v_tresorerie < p_depot_centimes + p_caution_centimes + p_amenagement_centimes");
    expect(f).toContain("errcode = 'KP402'");
  });

  it("passe trois écritures : dépôt 275, caution 275, aménagement 2135, toutes payées par 512", () => {
    expect(f).toContain("'bail_signature_' || v_workshop_id::text");
    expect(f).toContain("'bail_caution_' || v_workshop_id::text");
    expect(f).toContain("'amenagement_local_' || v_workshop_id::text");
    expect(f).toMatch(/'275', 'debit', p_depot_centimes/);
    expect(f).toMatch(/'275', 'debit', p_caution_centimes/);
    expect(f).toMatch(/'2135', 'debit', p_amenagement_centimes/);
    expect(f).toMatch(/'512', 'credit', p_caution_centimes/);
    expect(f).toMatch(/'512', 'credit', p_amenagement_centimes/);
  });

  it("pose les postes de départ comme avant, sur la grille du local", () => {
    expect(f).toContain(`'${MODULE_POSE_A_LA_SIGNATURE}', 2 + 3 * (i - 1), 1, false`);
    expect(f).toContain("3 * i <= w.largeur_grille");
  });
});

describe("migration 0051 : acheter_local avec frais d'achat et aménagement", () => {
  const f = fonction("acheter_local", "p_frais_acquisition_centimes");

  it("garde l'ancienne signature et ajoute la nouvelle, réservée à service_role", () => {
    expect(code).not.toMatch(/drop function[^;]*acheter_local/);
    for (const a of ["p_categorie text,", "p_ville text,", "p_amenagement_centimes bigint,"]) expect(f).toContain(a);
    expect(code).toMatch(
      /grant execute on function public\.acheter_local\(uuid, text, integer, bigint, bigint, bigint, bigint, integer, integer, integer, numeric, integer, timestamptz, bigint, jsonb, text, text, bigint, bigint, integer, integer, integer, integer\)\s*to service_role/,
    );
  });

  it("revérifie l'apport minimal puis la trésorerie : apport + frais + aménagement", () => {
    expect(f).toContain("apport_insuffisant");
    expect(f).toContain("v_tresorerie < p_apport_centimes + p_frais_acquisition_centimes + p_amenagement_centimes");
    expect(f).toContain("errcode = 'KP402'");
  });

  it("le prêt passe par creer_pret (plafond d'endettement revérifié), le local garde frais et aménagement", () => {
    expect(f).toContain("perform public.creer_pret(");
    expect(f).toContain("frais_acquisition_centimes");
    expect(f).toContain("amenagement_centimes");
    expect(f).toContain("returning id into v_workshop_id;");
  });

  it("achat 213 / 512 pour prix + frais, aménagement 2135 / 512", () => {
    expect(f).toContain("'achat_local_' || v_workshop_id::text");
    expect(f).toMatch(/'213', 'debit', p_prix_centimes \+ p_frais_acquisition_centimes/);
    expect(f).toMatch(/'512', 'credit', p_prix_centimes \+ p_frais_acquisition_centimes/);
    expect(f).toContain("'amenagement_local_' || v_workshop_id::text");
    expect(f).toMatch(/'2135', 'debit', p_amenagement_centimes/);
  });
});

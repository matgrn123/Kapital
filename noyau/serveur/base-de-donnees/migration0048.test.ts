import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrôle statique (la base n'est pas exécutée en test) : la migration 0048 (banque, chantier C)
 * ajoute prêteur et conditions aux prêts, les demandes de prêt, et signe une offre en une transaction.
 */
const lire = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("migration 0048 : offres des prêteurs", () => {
  const m = lire("../../../supabase/migrations/0048_banque_offres.sql");
  const signer = lire("../../../fonctionnalites/banque/serveur/api/signer-offre.ts");
  const negocier = lire("../../../fonctionnalites/banque/serveur/api/negocier-offre.ts");

  it("ajoute aux prêts prêteur, mode, sûretés, covenants, frais et TEG sans casser les prêts existants", () => {
    for (const col of ["preteur_id text", "mode text not null default 'amortissable'", "suretes jsonb", "covenants jsonb", "frais_dossier_centimes", "cout_suretes_centimes", "teg numeric", "demande_id uuid"]) {
      expect(m).toContain(`add column if not exists ${col}`);
    }
    expect(m).toMatch(/check \(mode in \('amortissable', 'in_fine'\)\)/);
    expect(m).not.toMatch(/drop (table|column)/i);
  });

  it("crée les demandes de prêt, lisibles par leur propriétaire seulement, sans écriture côté joueur", () => {
    expect(m).toMatch(/create table if not exists public\.loan_requests/);
    expect(m).toMatch(/alter table public\.loan_requests enable row level security/);
    expect(m).toMatch(/for select/);
    expect(m).not.toMatch(/on public\.loan_requests for (insert|update|delete)/);
  });

  it("une seule négociation par prêteur, enregistrée sous condition", () => {
    expect(m).toMatch(/not \(r\.negociations \? p_preteur_id\)/);
    expect(m).toMatch(/r\.expire_le > now\(\)/);
  });

  it("signe en une transaction : demande verrouillée et vérifiée, creer_pret, frais 6228/512 en une instruction", () => {
    expect(m).toMatch(/create or replace function public\.signer_offre_pret\(/);
    expect(m).toMatch(/for update/);
    expect(m).toContain("demande_expiree");
    expect(m).toContain("offre_differente_de_la_demande");
    expect(m).toMatch(/v_loan_id := public\.creer_pret\(/);
    expect(m).toMatch(/'6228', 'debit'/);
    expect(m).toMatch(/'512', 'credit'/);
    expect(m.match(/insert into public\.ledger_entries/g)).toHaveLength(1);
    expect(m).toMatch(/set statut = 'signee'/);
  });

  it("les deux fonctions ne sont appelables que par la clé de service", () => {
    for (const f of ["enregistrer_negociation_pret", "signer_offre_pret"]) {
      expect(m).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\)\\s+from public, anon, authenticated`, "s"));
      expect(m).toMatch(new RegExp(`grant execute on function public\\.${f}\\([^)]*\\)\\s+to service_role`, "s"));
    }
  });

  it("les routes recalculent l'offre côté serveur avant de signer ou de négocier", () => {
    expect(signer).toContain('rpc("signer_offre_pret"');
    expect(signer).toContain("reponsePreteur");
    expect(signer).not.toMatch(/body\.(taux|mensualite|frais)/);
    expect(negocier).toContain('rpc("enregistrer_negociation_pret"');
    expect(negocier).toContain("negocier(");
  });
});

-- Banque, chantier D : covenants et appel des sûretés (fonctionnalites/banque/decisions/D-besoin-garanties.md).
--
-- 1. loan_covenant_constats : à chaque fin de mois, le constat de chaque covenant d'un prêt
--    (valeur mesurée, seuil, marge, statut) et la suite donnée par le prêteur (avertissement,
--    exigibilité). Le compteur de mois de manquement consécutifs se relit ici le mois suivant.
-- 2. loan_suretes_appels : ce que l'appel des sûretés a produit pour un prêt déchu (une ligne par
--    sûreté appelée : prix obtenu, part imputée sur la dette, perte, excédent rendu).
--
-- Écrites seulement par le serveur (clé de service, boucle de fin de mois), lues seulement par le
-- propriétaire de la société. Les sûretés et covenants du contrat sont dans loans.suretes et
-- loans.covenants (migration 0048, chantier C).
-- Rejouable : if not exists partout, politiques supprimées puis recréées.

set statement_timeout = '60s';

-- 1. Constats de covenants -----------------------------------------------------------------------
create table if not exists public.loan_covenant_constats (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  mois_jeu integer not null check (mois_jeu >= 0),
  type text not null check (type in ('dette_sur_ebe_max', 'dette_sur_fonds_propres_max', 'tresorerie_min')),
  seuil numeric not null,
  -- null : ratio infini (dette avec un EBE ou des fonds propres nuls ou négatifs)
  valeur numeric,
  marge numeric not null check (marge >= -1 and marge <= 1),
  statut text not null check (statut in ('respecte', 'proche', 'manque')),
  manquements_consecutifs integer not null default 0 check (manquements_consecutifs >= 0),
  consequence text not null default 'aucune' check (consequence in ('aucune', 'avertissement', 'exigible')),
  cree_le timestamptz not null default now(),
  constraint loan_covenant_constats_unique unique (loan_id, mois_jeu, type)
);
create index if not exists loan_covenant_constats_company_idx
  on public.loan_covenant_constats(company_id, mois_jeu desc);

alter table public.loan_covenant_constats enable row level security;
drop policy if exists "loan_covenant_constats_select_own" on public.loan_covenant_constats;
create policy "loan_covenant_constats_select_own"
  on public.loan_covenant_constats for select
  using (exists (
    select 1 from public.companies c
    where c.id = loan_covenant_constats.company_id and c.owner_profile_id = auth.uid()
  ));
revoke insert, update, delete on public.loan_covenant_constats from anon, authenticated;

-- 2. Appels de sûretés ---------------------------------------------------------------------------
create table if not exists public.loan_suretes_appels (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  mois_jeu integer not null check (mois_jeu >= 0),
  type text not null check (type in (
    'caution_dirigeant', 'nantissement_fonds', 'nantissement_materiel', 'gage_stocks', 'hypotheque', 'garantie_publique'
  )),
  montant_realise_centimes bigint not null default 0 check (montant_realise_centimes >= 0),
  montant_impute_centimes bigint not null default 0 check (montant_impute_centimes >= 0),
  perte_centimes bigint not null default 0 check (perte_centimes >= 0),
  restitue_centimes bigint not null default 0 check (restitue_centimes >= 0),
  reste_du_apres_centimes bigint not null check (reste_du_apres_centimes >= 0),
  message text not null,
  cree_le timestamptz not null default now(),
  constraint loan_suretes_appels_unique unique (loan_id, mois_jeu, type)
);
create index if not exists loan_suretes_appels_company_idx
  on public.loan_suretes_appels(company_id, mois_jeu desc);

alter table public.loan_suretes_appels enable row level security;
drop policy if exists "loan_suretes_appels_select_own" on public.loan_suretes_appels;
create policy "loan_suretes_appels_select_own"
  on public.loan_suretes_appels for select
  using (exists (
    select 1 from public.companies c
    where c.id = loan_suretes_appels.company_id and c.owner_profile_id = auth.uid()
  ));
revoke insert, update, delete on public.loan_suretes_appels from anon, authenticated;

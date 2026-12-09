-- Banque, chantier C : prêteurs, offres, négociation (fonctionnalites/banque/decisions/C-offres.md).
--
-- 1. loans : prêteur, mode de remboursement (amortissable ou in fine), sûretés et covenants
--    retenus, frais de dossier, coût des sûretés, TEG, demande d'origine. Les prêts déjà en base
--    restent valables : prêteur inconnu (null), amortissables, sans sûreté ni frais.
-- 2. loan_requests : une demande déposée aux prêteurs (objet, montant, durée, mode). Elle fixe
--    l'instant de départ des délais de réponse des banques, garde le résultat des négociations
--    (une tentative par prêteur) et expire après offre_validite_heures.
-- 3. enregistrer_negociation_pret : enregistre une négociation une seule fois par prêteur, sous verrou.
-- 4. signer_offre_pret : une seule transaction pour signer l'offre recalculée par le serveur :
--    creer_pret (0026 : prêt, échéancier, écriture 512/164, plafond revérifié sous verrou), puis
--    prêteur et conditions sur le prêt, frais et sûretés en charges (6228 / 512), demande signée.
--
-- Écriture réservée au serveur (clé de service) ; le joueur ne fait que lire ses lignes.

set statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. loans
-- ---------------------------------------------------------------------------

alter table public.loans
  add column if not exists preteur_id text,
  add column if not exists mode text not null default 'amortissable',
  add column if not exists suretes jsonb not null default '[]'::jsonb,
  add column if not exists covenants jsonb not null default '[]'::jsonb,
  add column if not exists frais_dossier_centimes bigint not null default 0,
  add column if not exists cout_suretes_centimes bigint not null default 0,
  add column if not exists teg numeric,
  add column if not exists demande_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'loans_mode_check' and conrelid = 'public.loans'::regclass
  ) then
    alter table public.loans
      add constraint loans_mode_check check (mode in ('amortissable', 'in_fine'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'loans_frais_check' and conrelid = 'public.loans'::regclass
  ) then
    alter table public.loans
      add constraint loans_frais_check check (frais_dossier_centimes >= 0 and cout_suretes_centimes >= 0);
  end if;
end;
$$;

create index if not exists loans_preteur_idx on public.loans(company_id, preteur_id);

-- ---------------------------------------------------------------------------
-- 2. loan_requests
-- ---------------------------------------------------------------------------

create table if not exists public.loan_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  objet text not null check (objet in ('tresorerie', 'equipement', 'immobilier')),
  montant_centimes bigint not null check (montant_centimes > 0),
  duree_mois integer not null check (duree_mois > 0),
  mode text not null check (mode in ('amortissable', 'in_fine')),
  mois_jeu integer not null check (mois_jeu >= 0),
  cree_le timestamptz not null default now(),
  expire_le timestamptz not null,
  -- { "<preteur_id>": { "levier": "taux" | "suretes", "reussi": bool, "chances": num, "message": text } }
  negociations jsonb not null default '{}'::jsonb,
  statut text not null default 'ouverte' check (statut in ('ouverte', 'signee', 'annulee')),
  loan_id uuid references public.loans(id) on delete set null,
  check (expire_le > cree_le)
);
create index if not exists loan_requests_company_idx on public.loan_requests(company_id, cree_le desc);

alter table public.loan_requests enable row level security;
drop policy if exists "loan_requests_select_own" on public.loan_requests;
create policy "loan_requests_select_own"
  on public.loan_requests for select
  using (exists (select 1 from public.companies c where c.id = loan_requests.company_id and c.owner_profile_id = auth.uid()));
-- Aucune politique d'écriture : insertions et mises à jour passent par la clé de service.

-- ---------------------------------------------------------------------------
-- 3. enregistrer_negociation_pret
-- ---------------------------------------------------------------------------

create or replace function public.enregistrer_negociation_pret(
  p_demande_id uuid,
  p_company_id uuid,
  p_preteur_id text,
  p_resultat jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  if p_preteur_id is null or p_preteur_id = '' then
    raise exception 'preteur_invalide' using errcode = 'KP400';
  end if;
  -- Une seule tentative par prêteur : la mise à jour ne passe que si la clé est absente.
  update public.loan_requests r
  set negociations = r.negociations || jsonb_build_object(p_preteur_id, p_resultat)
  where r.id = p_demande_id
    and r.company_id = p_company_id
    and r.statut = 'ouverte'
    and r.expire_le > now()
    and not (r.negociations ? p_preteur_id)
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;

revoke all on function public.enregistrer_negociation_pret(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.enregistrer_negociation_pret(uuid, uuid, text, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 4. signer_offre_pret
-- ---------------------------------------------------------------------------

create or replace function public.signer_offre_pret(
  p_company_id uuid,
  p_demande_id uuid,
  p_preteur_id text,
  p_objet text,
  p_mode text,
  p_capital_centimes bigint,
  p_taux_annuel numeric,
  p_duree_mois integer,
  p_mois_jeu integer,
  p_instant_debut timestamptz,
  p_plafond_endettement_centimes bigint,
  p_echeancier jsonb,
  p_frais_dossier_centimes bigint,
  p_cout_suretes_centimes bigint,
  p_teg numeric,
  p_suretes jsonb,
  p_covenants jsonb,
  p_libelle_frais text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_demande public.loan_requests%rowtype;
  v_loan_id uuid;
  v_frais bigint;
begin
  if p_preteur_id is null or p_preteur_id = '' then
    raise exception 'preteur_invalide' using errcode = 'KP400';
  end if;
  if p_mode is null or p_mode not in ('amortissable', 'in_fine') then
    raise exception 'mode_invalide: %', p_mode using errcode = 'KP400';
  end if;
  if coalesce(p_frais_dossier_centimes, -1) < 0 or coalesce(p_cout_suretes_centimes, -1) < 0 then
    raise exception 'frais_invalides' using errcode = 'KP400';
  end if;
  v_frais := p_frais_dossier_centimes + p_cout_suretes_centimes;
  if v_frais >= p_capital_centimes then
    raise exception 'frais_superieurs_au_pret' using errcode = 'KP400';
  end if;

  -- La demande : verrouillée, ouverte, non expirée, et identique à l'offre signée.
  select * into v_demande
  from public.loan_requests r
  where r.id = p_demande_id and r.company_id = p_company_id
  for update;
  if not found then
    raise exception 'demande_introuvable: %', p_demande_id using errcode = 'KP404';
  end if;
  if v_demande.statut <> 'ouverte' then
    raise exception 'demande_deja_signee' using errcode = 'KP409';
  end if;
  if v_demande.expire_le <= now() then
    raise exception 'demande_expiree' using errcode = 'KP410';
  end if;
  if v_demande.objet <> p_objet or v_demande.montant_centimes <> p_capital_centimes
     or v_demande.duree_mois <> p_duree_mois or v_demande.mode <> p_mode then
    raise exception 'offre_differente_de_la_demande' using errcode = 'KP400';
  end if;

  -- Prêt, échéancier et mise à disposition 512 / 164, plafond d'endettement revérifié sous verrou.
  v_loan_id := public.creer_pret(
    p_company_id, p_objet, p_capital_centimes, p_taux_annuel, p_duree_mois,
    p_mois_jeu, p_instant_debut, p_plafond_endettement_centimes, p_echeancier
  );

  update public.loans
  set preteur_id = p_preteur_id,
      mode = p_mode,
      suretes = coalesce(p_suretes, '[]'::jsonb),
      covenants = coalesce(p_covenants, '[]'::jsonb),
      frais_dossier_centimes = p_frais_dossier_centimes,
      cout_suretes_centimes = p_cout_suretes_centimes,
      teg = p_teg,
      demande_id = p_demande_id
  where id = v_loan_id;

  -- Frais de dossier et coût des sûretés : une charge (6228) payée par la banque (512).
  if v_frais > 0 then
    insert into public.ledger_entries
      (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
    values
      (p_company_id, 'frais_pret_' || v_loan_id::text, p_mois_jeu, p_libelle_frais, '6228', 'debit', v_frais),
      (p_company_id, 'frais_pret_' || v_loan_id::text, p_mois_jeu, p_libelle_frais, '512', 'credit', v_frais);
  end if;

  update public.loan_requests
  set statut = 'signee', loan_id = v_loan_id
  where id = p_demande_id;

  return v_loan_id;
end;
$$;

revoke all on function public.signer_offre_pret(
  uuid, uuid, text, text, text, bigint, numeric, integer, integer, timestamptz, bigint, jsonb, bigint, bigint, numeric, jsonb, jsonb, text
) from public, anon, authenticated;
grant execute on function public.signer_offre_pret(
  uuid, uuid, text, text, text, bigint, numeric, integer, integer, timestamptz, bigint, jsonb, bigint, bigint, numeric, jsonb, jsonb, text
) to service_role;

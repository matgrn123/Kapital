-- 0052 : Analyse financière (outil séparé du jeu, vraies sociétés cotées).
-- Tables af_* : chaque utilisateur ne voit et ne modifie que ses lignes (RLS sur user_id).
-- Exceptions : af_usage_ia et af_analyses_texte sont en lecture seule côté navigateur ;
-- seul le serveur (clé de service) y écrit, pour que le budget IA ne puisse pas être contourné.
-- Aucun lien avec les tables du jeu. Montants en centimes (entiers).

set statement_timeout = '60s';

create table if not exists public.af_societes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nom text not null check (length(nom) between 1 and 200),
  ticker text,
  isin text,
  created_at timestamptz not null default now(),
  unique (user_id, nom)
);

create table if not exists public.af_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  societe_id uuid not null references public.af_societes(id) on delete cascade,
  exercice integer not null check (exercice between 1990 and 2100),
  type text not null check (type in ('deu', 'esef')),
  chemin_storage text not null,
  nom_fichier text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  taille_octets bigint not null check (taille_octets > 0),
  nombre_pages integer,
  created_at timestamptz not null default now(),
  unique (user_id, sha256)
);
create index if not exists af_documents_societe on public.af_documents (societe_id, exercice);

create table if not exists public.af_chiffres (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  societe_id uuid not null references public.af_societes(id) on delete cascade,
  exercice integer not null check (exercice between 1990 and 2100),
  source text not null check (source in ('esef', 'manuel')),
  document_id uuid references public.af_documents(id) on delete set null,
  chiffres jsonb not null,
  updated_at timestamptz not null default now(),
  unique (societe_id, exercice)
);

create table if not exists public.af_analyses_texte (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.af_documents(id) on delete cascade,
  sha256 text not null,
  modele text not null,
  resultat jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, sha256)
);

create table if not exists public.af_usage_ia (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid references public.af_documents(id) on delete set null,
  modele text not null,
  tokens_entree integer not null check (tokens_entree >= 0),
  tokens_sortie integer not null check (tokens_sortie >= 0),
  tokens_cache_lecture integer not null default 0 check (tokens_cache_lecture >= 0),
  cout_centimes_usd integer not null check (cout_centimes_usd >= 0),
  mois text not null check (mois ~ '^\d{4}-\d{2}$'),
  created_at timestamptz not null default now()
);
create index if not exists af_usage_ia_mois on public.af_usage_ia (user_id, mois);

create table if not exists public.af_reglages (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plafond_mensuel_centimes_usd integer not null default 10000 check (plafond_mensuel_centimes_usd >= 0),
  criteres jsonb not null default '[]'::jsonb,
  hypotheses_dcf jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.af_cours (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  societe_id uuid not null references public.af_societes(id) on delete cascade,
  date_cours date not null,
  cours_centimes bigint not null check (cours_centimes > 0),
  created_at timestamptz not null default now(),
  unique (societe_id, date_cours)
);

-- RLS : tout est fermé par défaut, puis ouvert ligne par ligne au propriétaire.
do $$
declare t text;
begin
  foreach t in array array['af_societes','af_documents','af_chiffres','af_analyses_texte','af_usage_ia','af_reglages','af_cours']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('create policy %I on public.%I for select using (user_id = auth.uid())', t || '_select_own', t);
  end loop;
  foreach t in array array['af_societes','af_documents','af_chiffres','af_reglages','af_cours']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('create policy %I on public.%I for insert with check (user_id = auth.uid())', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for delete using (user_id = auth.uid())', t || '_delete_own', t);
  end loop;
end $$;

-- Stockage privé des fichiers (DEU, ESEF) : un dossier par utilisateur (<user_id>/...).
insert into storage.buckets (id, name, public, file_size_limit)
values ('analyse-financiere', 'analyse-financiere', false, 104857600)
on conflict (id) do nothing;

drop policy if exists "af_storage_select_own" on storage.objects;
create policy "af_storage_select_own" on storage.objects for select
  using (bucket_id = 'analyse-financiere' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "af_storage_insert_own" on storage.objects;
create policy "af_storage_insert_own" on storage.objects for insert
  with check (bucket_id = 'analyse-financiere' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "af_storage_delete_own" on storage.objects;
create policy "af_storage_delete_own" on storage.objects for delete
  using (bucket_id = 'analyse-financiere' and (storage.foldername(name))[1] = auth.uid()::text);

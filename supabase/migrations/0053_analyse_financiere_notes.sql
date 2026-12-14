-- 0053 : notes saisies à la main par société (analyse financière, outil séparé du jeu).
-- Multiples des concurrents, opérations des dirigeants, chiffres lus dans le texte du DEU
-- (avec la page). Une ligne par société ; comme les autres tables af_*, protégée par RLS.

create table if not exists public.af_notes_societe (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  societe_id uuid not null references public.af_societes(id) on delete cascade,
  concurrents jsonb not null default '[]'::jsonb,
  dirigeants jsonb not null default '[]'::jsonb,
  chiffres_texte jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (societe_id)
);

alter table public.af_notes_societe enable row level security;

drop policy if exists af_notes_societe_select_own on public.af_notes_societe;
create policy af_notes_societe_select_own on public.af_notes_societe for select using (user_id = auth.uid());
drop policy if exists af_notes_societe_insert_own on public.af_notes_societe;
create policy af_notes_societe_insert_own on public.af_notes_societe for insert with check (user_id = auth.uid());
drop policy if exists af_notes_societe_update_own on public.af_notes_societe;
create policy af_notes_societe_update_own on public.af_notes_societe for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists af_notes_societe_delete_own on public.af_notes_societe;
create policy af_notes_societe_delete_own on public.af_notes_societe for delete using (user_id = auth.uid());

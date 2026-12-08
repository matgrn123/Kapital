-- 0049 : cohérence entre le message et le produit (ticket du 8 déc. 2026).
--
-- Chaque action marketing garde le message choisi par le joueur, la cohérence calculée par le
-- moteur (0 à 1) et, si un scandale a été tiré, le mois de jeu où il éclate (1 à 3 mois plus
-- tard). La clôture de ce mois-là lit les scandales du mois : désirabilité en baisse, amende
-- pour greenwashing, gouvernance du score ESG en baisse. Aucune fonction n'est modifiée.

set statement_timeout = '60s';

alter table public.marketing_actions
  add column if not exists message text,
  add column if not exists coherence numeric,
  add column if not exists mois_jeu integer,
  add column if not exists mois_scandale integer;

alter table public.marketing_actions drop constraint if exists marketing_actions_message_check;
alter table public.marketing_actions
  add constraint marketing_actions_message_check
  check (message is null or message in ('tendance', 'prix_bas', 'luxe', 'ecolo'));

alter table public.marketing_actions drop constraint if exists marketing_actions_coherence_check;
alter table public.marketing_actions
  add constraint marketing_actions_coherence_check
  check (coherence is null or (coherence >= 0 and coherence <= 1));

create index if not exists marketing_actions_scandale_idx
  on public.marketing_actions(company_id, mois_scandale)
  where mois_scandale is not null;

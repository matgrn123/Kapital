-- 0051 : affichage urbain (ticket « Affichage urbain », validé le 9 déc. 2026).
--
-- Une campagne d'affichage garde son détail (réseau, affiches, semaines, réservée ou non,
-- boutique visée, contacts) et le mois de jeu où elle agit. Une campagne réservée démarre au
-- début du mois suivant : son effet sur la marque, calculé à la réservation, est enregistré dans
-- effet_reserve et appliqué à la clôture du mois qui précède. Aucune fonction n'est modifiée.

set statement_timeout = '60s';

alter table public.marketing_actions
  add column if not exists details jsonb,
  add column if not exists mois_effet integer,
  add column if not exists effet_reserve jsonb;

create index if not exists marketing_actions_effet_idx
  on public.marketing_actions(company_id, mois_effet)
  where mois_effet is not null;

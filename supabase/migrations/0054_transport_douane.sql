-- Ticket « Transport et douane » (prod-13, validé le 14 décembre 2026).
-- Chaque producteur a un mode de transport et un régime douanier ; les montants viennent des
-- paramètres (transport_camion/bateau_par_piece_centimes, droits_douane_standard).
alter table public.faconniers
  add column if not exists mode_transport text not null default 'camion'
    check (mode_transport in ('aucun', 'camion', 'bateau')),
  add column if not exists regime_douane text not null default 'ue'
    check (regime_douane in ('ue', 'accord', 'standard'));

update public.faconniers set mode_transport = 'bateau', regime_douane = 'accord' where id in ('fac_bd', 'fac_pk');
update public.faconniers set mode_transport = 'bateau', regime_douane = 'standard' where id = 'fac_cn';
update public.faconniers set mode_transport = 'camion', regime_douane = 'accord' where id = 'fac_tr';
update public.faconniers set mode_transport = 'camion', regime_douane = 'ue' where id in ('fac_pt', 'fac_it');
-- Le grossiste local est en France : pas de transport international.
update public.faconniers set mode_transport = 'aucun', regime_douane = 'ue' where id = 'gros_local';

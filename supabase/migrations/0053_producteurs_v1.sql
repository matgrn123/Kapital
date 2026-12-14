-- Ticket « Liste des producteurs » (validé par Mathieu le 14 décembre 2026) : la sous-traitance
-- propose 2 ou 3 producteurs par vêtement, dans de vrais pays, avec des noms fictifs.
--
--   t-shirt : Bangladesh, Turquie, Portugal   sweat : Pakistan, Turquie, Portugal
--   maillot : Chine, Portugal, Italie
--
-- Décisions :
-- 1. Un producteur livre le vêtement fini, matière comprise (fournit_matiere = vrai) : au départ,
--    le joueur n'a ni atelier ni matière, il choisit seulement quoi, où et combien. Le prix
--    du catalogue est donc le prix complet d'une pièce (ordres de grandeur réels, 2025).
-- 2. Délais de départ très courts et presque identiques (réponse de Mathieu : « très peu d'avantage »
--    pour prendre le jeu en main vite) : de 10 à 30 minutes, au lieu de 25 à 70 jours en vrai.
--    delai_heures devient décimal pour les exprimer.
-- 3. Le minimum de commande peut changer par produit (faconnier_catalogue.minimum_commande) ;
--    sinon c'est celui du producteur.
-- 4. Chaque producteur a une fiabilité (probabilité de livrer à l'heure), un niveau de qualité, un
--    taux de pièces défectueuses et un indicateur « normé ». La fiabilité joue tout de suite ; la
--    norme et les défauts serviront aux tickets Traçabilité et Contrôle qualité.
-- 5. Un producteur peut se débloquer à une étape (etape_debloquee, 0 pour tous au départ).
-- Les anciens ordres gardent leur prix et leur producteur. Rejouable.

set statement_timeout = '60s';

alter table public.faconniers
  alter column delai_heures type numeric(8, 4);

alter table public.faconniers
  add column if not exists norme boolean not null default true,
  add column if not exists qualite text not null default 'standard',
  add column if not exists taux_defauts numeric not null default 0.02,
  add column if not exists etape_debloquee integer not null default 0;

alter table public.faconniers
  drop constraint if exists faconniers_qualite_check;
alter table public.faconniers
  add constraint faconniers_qualite_check check (qualite in ('standard', 'superieure'));
alter table public.faconniers
  drop constraint if exists faconniers_taux_defauts_check;
alter table public.faconniers
  add constraint faconniers_taux_defauts_check check (taux_defauts >= 0 and taux_defauts <= 1);

alter table public.faconnier_catalogue
  add column if not exists minimum_commande integer;

alter table public.faconnier_catalogue
  drop constraint if exists faconnier_catalogue_minimum_positif;
alter table public.faconnier_catalogue
  add constraint faconnier_catalogue_minimum_positif check (minimum_commande is null or minimum_commande > 0);

-- Producteurs --------------------------------------------------------------------------------------
-- Le délai de paiement reste d'un mois ; delai_mois (obsolète) vaut 0.

insert into public.faconniers (id, nom, pays, delai_mois, fiabilite, minimum_commande, delai_paiement_mois, delai_heures, fournit_matiere, norme, qualite, taux_defauts)
values
  ('fac_bd', 'Dhaka Knit Works', 'Bangladesh', 0, 0.80, 500, 1, 0.5000, true, false, 'standard', 0.05),
  ('fac_pk', 'Sialkot Apparel', 'Pakistan', 0, 0.80, 300, 1, 0.4167, true, false, 'standard', 0.04),
  ('fac_cn', 'Shantou Swimwear', 'Chine', 0, 0.85, 300, 1, 0.5000, true, false, 'standard', 0.04),
  ('fac_it', 'Atelier Prato', 'Italie', 0, 0.95, 100, 1, 0.2000, true, true, 'superieure', 0.01)
on conflict (id) do nothing;

-- Les deux producteurs existants livrent maintenant le vêtement fini ; délais ramenés à quelques minutes.
update public.faconniers set
  fournit_matiere = true, norme = true, fiabilite = 0.95, qualite = 'superieure', taux_defauts = 0.01,
  delai_heures = 0.1667, minimum_commande = 100
where id = 'fac_pt';
update public.faconniers set
  fournit_matiere = true, norme = true, fiabilite = 0.90, qualite = 'standard', taux_defauts = 0.03,
  delai_heures = 0.2500, minimum_commande = 300
where id = 'fac_tr';

-- Catalogue : prix complet d'une pièce, en centimes. Une ligne par producteur et par vêtement.
-- (les prix de façon seule de la migration 0052 sont remplacés)

delete from public.faconnier_catalogue
where faconnier_id in ('fac_pt', 'fac_tr', 'fac_bd', 'fac_pk', 'fac_cn', 'fac_it')
  and product_id in ('prod_tshirt', 'prod_sweat', 'prod_maillot');

insert into public.faconnier_catalogue (faconnier_id, product_id, prix_par_piece_centimes, minimum_commande) values
  ('fac_bd', 'prod_tshirt', 250, 500),
  ('fac_tr', 'prod_tshirt', 450, 300),
  ('fac_pt', 'prod_tshirt', 700, 100),
  ('fac_pk', 'prod_sweat', 900, 300),
  ('fac_tr', 'prod_sweat', 1300, 200),
  ('fac_pt', 'prod_sweat', 1900, 100),
  ('fac_cn', 'prod_maillot', 600, 300),
  ('fac_pt', 'prod_maillot', 1400, 100),
  ('fac_it', 'prod_maillot', 2000, 100);

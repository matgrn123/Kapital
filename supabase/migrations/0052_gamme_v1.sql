-- Ticket « Liste des vêtements » (validé par Mathieu le 11 décembre 2026, accord d'Elsa et de Skander) :
-- la gamme V1 devient t-shirt, sweat à capuche et maillot de bain. Chemise et sac en toile sortent du jeu.
--
-- 1. Deux matières et deux produits nouveaux, au mètre comme les matières existantes (le passage au
--    kilo et le coton bio viendront avec les tickets « T-shirt » et « Fournisseurs de matières »).
-- 2. Les fournisseurs et façonniers existants proposent ces matières et ces produits.
-- 3. Une colonne products.actif : chemise et sac passent à faux. Les écrans n'offrent plus que les
--    produits actifs ; les noms restent lisibles pour l'historique (écritures, ordres).
-- 4. Réponse de Mathieu : le stock de chemises et de sacs déjà fabriqué ne se vend plus. On retire
--    donc ces produits des catalogues des joueurs (les ventes ne portent que sur le catalogue). Les
--    pièces restent au stock, à leur valeur, sans être vendues.
-- 5. Les PNJ remplacent chemise et sac par sweat et maillot, au même niveau de gamme, pour que le
--    marché garde des concurrents sur chaque vêtement.
--
-- Rejouable : chaque étape vérifie l'état avant d'écrire.

set statement_timeout = '60s';

-- 1. Matières et produits -------------------------------------------------------------------------

insert into public.materials (id, type, nom, unite) values
  ('mat_molleton', 'molleton', 'Molleton de coton', 'metre'),
  ('mat_tissu_maillot', 'tissu_maillot', 'Tissu de maillot (polyamide-élasthanne)', 'metre')
on conflict (id) do nothing;

insert into public.products (id, type, nom, matiere_id, consommation_par_piece, fournitures_par_piece_centimes, temps_standard_minutes) values
  -- Sweat : environ 1,6 m de molleton, cordon et bord-côte ; environ 1 h de façon.
  ('prod_sweat', 'sweat_capuche', 'Sweat à capuche', 'mat_molleton', 1.6, 150, 60),
  -- Maillot : environ 0,5 m de tissu, doublure et élastiques ; environ 40 min de façon.
  ('prod_maillot', 'maillot_bain', 'Maillot de bain', 'mat_tissu_maillot', 0.5, 80, 40)
on conflict (id) do nothing;

-- 2. Fournisseurs et façonniers existants ---------------------------------------------------------
-- Prix au mètre : molleton 4,50 à 6,50 € (≈ 0,45 kg le mètre à 9 à 13 € le kilo) ; tissu de maillot
-- 11 à 18 € (8 à 16 € en vrai selon l'origine, plus cher en petite quantité).

insert into public.supplier_catalogue (supplier_id, material_id, prix_centimes)
select v.supplier_id, v.material_id, v.prix_centimes
from (values
  ('four_fr', 'mat_molleton', 650),
  ('four_pt', 'mat_molleton', 550),
  ('four_tr', 'mat_molleton', 450),
  ('four_fr', 'mat_tissu_maillot', 1800),
  ('four_pt', 'mat_tissu_maillot', 1500),
  ('four_tr', 'mat_tissu_maillot', 1100)
) as v(supplier_id, material_id, prix_centimes)
where exists (select 1 from public.suppliers s where s.id = v.supplier_id)
  and not exists (
    select 1 from public.supplier_catalogue c
    where c.supplier_id = v.supplier_id and c.material_id = v.material_id
  );

-- Prix de façon (le façonnier travaille avec la matière du joueur), dans le rapport des temps de façon.
insert into public.faconnier_catalogue (faconnier_id, product_id, prix_par_piece_centimes)
select v.faconnier_id, v.product_id, v.prix
from (values
  ('fac_pt', 'prod_sweat', 900),
  ('fac_tr', 'prod_sweat', 600),
  ('fac_pt', 'prod_maillot', 700),
  ('fac_tr', 'prod_maillot', 500)
) as v(faconnier_id, product_id, prix)
where exists (select 1 from public.faconniers f where f.id = v.faconnier_id)
  and not exists (
    select 1 from public.faconnier_catalogue c
    where c.faconnier_id = v.faconnier_id and c.product_id = v.product_id
  );

-- 3. Produits actifs ------------------------------------------------------------------------------

alter table public.products
  add column if not exists actif boolean not null default true;

update public.products set actif = false where id in ('prod_chemise', 'prod_sac_toile');

-- 5. PNJ : chemise → sweat, sac → maillot, prix selon leur gamme (avant l'étape 4, qui vide les
--    catalogues des joueurs seulement).

update public.company_products cp
set product_id = 'prod_sweat',
    prix_vente_directe_centimes = case c.gamme
      when 'entree' then 3500 + (abs(hashtext(c.id::text)) % 1500)
      when 'milieu' then 7000 + (abs(hashtext(c.id::text)) % 4000)
      else 18000 + (abs(hashtext(c.id::text)) % 10000) end,
    prix_revendeur_centimes = case c.gamme
      when 'entree' then (3500 + (abs(hashtext(c.id::text)) % 1500)) / 2
      when 'milieu' then (7000 + (abs(hashtext(c.id::text)) % 4000)) / 2
      else (18000 + (abs(hashtext(c.id::text)) % 10000)) / 2 end
from public.companies c
where cp.company_id = c.id
  and c.owner_profile_id is null
  and cp.product_id = 'prod_chemise'
  and not exists (
    select 1 from public.company_products x where x.company_id = c.id and x.product_id = 'prod_sweat'
  );

update public.company_products cp
set product_id = 'prod_maillot',
    prix_vente_directe_centimes = case c.gamme
      when 'entree' then 2500 + (abs(hashtext(c.id::text)) % 1500)
      when 'milieu' then 5500 + (abs(hashtext(c.id::text)) % 3000)
      else 15000 + (abs(hashtext(c.id::text)) % 10000) end,
    prix_revendeur_centimes = case c.gamme
      when 'entree' then (2500 + (abs(hashtext(c.id::text)) % 1500)) / 2
      when 'milieu' then (5500 + (abs(hashtext(c.id::text)) % 3000)) / 2
      else (15000 + (abs(hashtext(c.id::text)) % 10000)) / 2 end
from public.companies c
where cp.company_id = c.id
  and c.owner_profile_id is null
  and cp.product_id = 'prod_sac_toile'
  and not exists (
    select 1 from public.company_products x where x.company_id = c.id and x.product_id = 'prod_maillot'
  );

-- 4. Joueurs : chemise et sac ne se vendent plus (réponse de Mathieu). Après l'étape 5, il ne reste
--    des lignes chemise ou sac que chez les joueurs (ou chez un PNJ qui avait déjà sweat et maillot).

delete from public.company_products
where product_id in ('prod_chemise', 'prod_sac_toile');

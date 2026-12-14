-- 0051 : Locaux, le catalogue complet (atelier, usine, bureau), avec caution bancaire, aménagement,
-- frais d'achat et choix de la ville. Carte vierge, dossier « Fonctionnalités / Gestion / Locaux ».
--
-- 1. workshops : catégorie du local (atelier, usine, bureau), ville (petite, grande), caution
--    bancaire, aménagement payé à l'entrée, frais d'achat. Les anciens locaux gardent leurs valeurs
--    (catégorie atelier, ville petite, montants à 0). Deux rangements de données, sans montant :
--    un local sans bâtiment du catalogue devient un « petit_atelier » (ce que permet un local se lit
--    par son bâtiment) ; le « batiment_industriel », devenu une usine au catalogue, passe en usine.
-- 2. signer_bail : nouvelle version (16 arguments) qui prend la catégorie, la ville, la caution,
--    l'aménagement et la grille du local ; elle passe trois écritures (dépôt 275 / 512, caution
--    275 / 512, aménagement 2135 / 512) et revérifie la trésorerie sous verrou. L'ancienne version
--    (8 arguments, 0040) reste telle quelle : le code d'avant la bascule l'appelle encore.
-- 3. acheter_local : nouvelle version (23 arguments) avec les frais d'achat (213 reçoit prix + frais),
--    l'aménagement (2135 / 512) et la grille du local. L'ancienne version (15 arguments, 0040) reste.
--
-- Les montants (dépôt, caution, aménagement, frais d'achat, prix selon la ville) viennent de
-- packages/content (batiments-v1.json, parametres-v1.json) et sont calculés par le moteur
-- (fonctionnalites/locaux/regles) dans les routes ; la base ne revérifie que ce qu'elle doit
-- protéger : l'apport minimal, le plafond d'endettement (creer_pret) et la trésorerie.
-- La boutique (points_de_vente) n'est pas touchée ici. La fin de bail (restitution du dépôt et de la
-- caution, sortie de l'aménagement) est calculée par le moteur à la clôture du mois.
--
-- Rejouable : if not exists, create or replace. À appliquer avant de déployer le code qui lit les
-- nouvelles colonnes.

set statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. Colonnes de workshops
-- ---------------------------------------------------------------------------

alter table public.workshops
  add column if not exists categorie text not null default 'atelier'
    check (categorie in ('atelier', 'usine', 'bureau'));
alter table public.workshops
  add column if not exists ville text not null default 'petite'
    check (ville in ('petite', 'grande'));
alter table public.workshops
  add column if not exists caution_bancaire_centimes bigint not null default 0 check (caution_bancaire_centimes >= 0);
alter table public.workshops
  add column if not exists amenagement_centimes bigint not null default 0 check (amenagement_centimes >= 0);
alter table public.workshops
  add column if not exists frais_acquisition_centimes bigint not null default 0 check (frais_acquisition_centimes >= 0);

comment on column public.workshops.categorie is
  '0051 : atelier, usine ou bureau. La boutique (le magasin) n''est pas un local de cette table.';
comment on column public.workshops.ville is
  '0051 : petite ou grande ville ; la grande a un loyer et un prix plus élevés (paramètres ville_grande_*).';
comment on column public.workshops.caution_bancaire_centimes is
  '0051 : caution bancaire versée à la signature du bail (275, argent bloqué), rendue en fin de bail.';
comment on column public.workshops.amenagement_centimes is
  '0051 : aménagement payé à l''entrée (2135), amorti en 28135 sur local_amortissement_amenagement_mois.';
comment on column public.workshops.frais_acquisition_centimes is
  '0051 : frais d''achat payés comptant (droits de mutation, notaire), ajoutés au coût de la construction (213).';

update public.workshops set batiment_id = 'petit_atelier' where batiment_id is null;
update public.workshops set categorie = 'usine' where batiment_id = 'batiment_industriel';

-- ---------------------------------------------------------------------------
-- 2. Bail : dépôt, caution, aménagement
-- ---------------------------------------------------------------------------

create or replace function public.signer_bail(
  p_company_id uuid,
  p_batiment_id text,
  p_surface_m2 integer,
  p_loyer_centimes bigint,
  p_charges_centimes bigint,
  p_depot_centimes bigint,
  p_nombre_machines integer,
  p_mois_jeu integer,
  p_categorie text,
  p_ville text,
  p_caution_centimes bigint,
  p_amenagement_centimes bigint,
  p_largeur_grille integer,
  p_hauteur_grille integer,
  p_entree_x integer,
  p_entree_y integer
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tresorerie bigint;
  v_workshop_id uuid;
begin
  if p_batiment_id is null or length(p_batiment_id) = 0 then
    raise exception 'batiment_invalide' using errcode = 'KP400';
  end if;
  if p_categorie is null or p_categorie not in ('atelier', 'usine', 'bureau') then
    raise exception 'categorie_invalide' using errcode = 'KP400';
  end if;
  if p_ville is null or p_ville not in ('petite', 'grande') then
    raise exception 'ville_invalide' using errcode = 'KP400';
  end if;
  if p_surface_m2 is null or p_surface_m2 <= 0
     or p_loyer_centimes is null or p_loyer_centimes < 0
     or p_charges_centimes is null or p_charges_centimes < 0
     or p_depot_centimes is null or p_depot_centimes < 0
     or p_caution_centimes is null or p_caution_centimes < 0
     or p_amenagement_centimes is null or p_amenagement_centimes < 0
     or p_nombre_machines is null or p_nombre_machines < 0
     or p_mois_jeu is null or p_mois_jeu < 0 then
    raise exception 'bail_invalide' using errcode = 'KP400';
  end if;
  if p_largeur_grille is null or p_largeur_grille < 1
     or p_hauteur_grille is null or p_hauteur_grille < 1
     or p_entree_x is null or p_entree_x < 0 or p_entree_x >= p_largeur_grille
     or p_entree_y is null or p_entree_y < 0 or p_entree_y >= p_hauteur_grille then
    raise exception 'grille_invalide' using errcode = 'KP400';
  end if;
  -- Un bureau n'a pas de poste de couture : il accueille de l'encadrement.
  if p_categorie = 'bureau' and p_nombre_machines > 0 then
    raise exception 'bureau_sans_poste' using errcode = 'KP400';
  end if;

  -- Verrou sur l'entreprise : deux signatures simultanées se mettent en file (chacune son local).
  select c.tresorerie_centimes into v_tresorerie
  from public.companies c
  where c.id = p_company_id
  for update;
  if not found then
    raise exception 'entreprise_introuvable: %', p_company_id using errcode = 'KP404';
  end if;

  -- Revérifié sous verrou : la route l'a déjà contrôlé avec le moteur.
  if v_tresorerie < p_depot_centimes + p_caution_centimes + p_amenagement_centimes then
    raise exception 'tresorerie_insuffisante: il manque %',
      p_depot_centimes + p_caution_centimes + p_amenagement_centimes - v_tresorerie
      using errcode = 'KP402';
  end if;

  insert into public.workshops
    (company_id, surface_m2, loyer_mensuel_centimes, batiment_id,
     mode_detention, depot_garantie_centimes, charges_mensuelles_centimes, mois_signature,
     categorie, ville, caution_bancaire_centimes, amenagement_centimes,
     largeur_grille, hauteur_grille, entree_x, entree_y)
  values
    (p_company_id, p_surface_m2, p_loyer_centimes, p_batiment_id,
     'bail', p_depot_centimes, p_charges_centimes, p_mois_jeu,
     p_categorie, p_ville, p_caution_centimes, p_amenagement_centimes,
     p_largeur_grille, p_hauteur_grille, p_entree_x, p_entree_y)
  returning id into v_workshop_id;

  -- 3D-3 : les postes fournis avec le local sont posés dans le plan (rangée du haut,
  -- x = 2, 5, 8…, y = 1 ; même formule que positionsPostesALaSignature du moteur, validée par
  -- validerPlanEtage). Un poste qui ne tiendrait pas dans la largeur de la grille n'est pas posé.
  -- Pas d'écriture comptable : ils font partie du local.
  insert into public.placed_modules (workshop_id, module_type_id, x, y, pivote)
  select v_workshop_id, 'poste_couture_base', 2 + 3 * (i - 1), 1, false
  from generate_series(1, p_nombre_machines) as i,
       public.workshops w
  where w.id = v_workshop_id
    and 3 * i <= w.largeur_grille
    and w.hauteur_grille >= 2;

  -- Dépôt de garantie : 275 (actif) au débit, 512 (banque) au crédit. Pas de passage par le résultat.
  if p_depot_centimes > 0 then
    insert into public.ledger_entries
      (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
    values
      (p_company_id, 'bail_signature_' || v_workshop_id::text, p_mois_jeu,
       'Dépôt de garantie versé (signature du bail)', '275', 'debit', p_depot_centimes),
      (p_company_id, 'bail_signature_' || v_workshop_id::text, p_mois_jeu,
       'Dépôt de garantie versé (signature du bail)', '512', 'credit', p_depot_centimes);
  end if;

  -- Caution bancaire : argent bloqué, comme le dépôt (275 / 512), rendue en fin de bail.
  if p_caution_centimes > 0 then
    insert into public.ledger_entries
      (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
    values
      (p_company_id, 'bail_caution_' || v_workshop_id::text, p_mois_jeu,
       'Caution bancaire (argent bloqué, rendu en fin de bail)', '275', 'debit', p_caution_centimes),
      (p_company_id, 'bail_caution_' || v_workshop_id::text, p_mois_jeu,
       'Caution bancaire (argent bloqué, rendu en fin de bail)', '512', 'credit', p_caution_centimes);
  end if;

  -- Aménagement : immobilisation 2135 au débit, 512 au crédit ; amorti par le moteur à la clôture
  -- (681 / 28135), sorti en fin de bail.
  if p_amenagement_centimes > 0 then
    insert into public.ledger_entries
      (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
    values
      (p_company_id, 'amenagement_local_' || v_workshop_id::text, p_mois_jeu,
       'Aménagement du local', '2135', 'debit', p_amenagement_centimes),
      (p_company_id, 'amenagement_local_' || v_workshop_id::text, p_mois_jeu,
       'Aménagement du local', '512', 'credit', p_amenagement_centimes);
  end if;

  return v_workshop_id;
end;
$$;
revoke all on function public.signer_bail(uuid, text, integer, bigint, bigint, bigint, integer, integer, text, text, bigint, bigint, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.signer_bail(uuid, text, integer, bigint, bigint, bigint, integer, integer, text, text, bigint, bigint, integer, integer, integer, integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3. Achat à crédit : frais d'achat et aménagement
-- ---------------------------------------------------------------------------

create or replace function public.acheter_local(
  p_company_id uuid,
  p_batiment_id text,
  p_surface_m2 integer,
  p_prix_centimes bigint,
  p_apport_centimes bigint,
  p_apport_minimal_centimes bigint,
  p_charges_centimes bigint,
  p_nombre_machines integer,
  p_duree_amortissement_mois integer,
  p_mois_jeu integer,
  p_taux_annuel numeric,
  p_duree_pret_mois integer,
  p_instant_debut timestamptz,
  p_plafond_endettement_centimes bigint,
  p_echeancier jsonb,
  p_categorie text,
  p_ville text,
  p_frais_acquisition_centimes bigint,
  p_amenagement_centimes bigint,
  p_largeur_grille integer,
  p_hauteur_grille integer,
  p_entree_x integer,
  p_entree_y integer
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tresorerie bigint;
  v_workshop_id uuid;
  v_pret bigint;
  v_mode text;
begin
  if p_batiment_id is null or length(p_batiment_id) = 0 then
    raise exception 'batiment_invalide' using errcode = 'KP400';
  end if;
  if p_categorie is null or p_categorie not in ('atelier', 'usine', 'bureau') then
    raise exception 'categorie_invalide' using errcode = 'KP400';
  end if;
  if p_ville is null or p_ville not in ('petite', 'grande') then
    raise exception 'ville_invalide' using errcode = 'KP400';
  end if;
  if p_surface_m2 is null or p_surface_m2 <= 0
     or p_prix_centimes is null or p_prix_centimes <= 0
     or p_apport_centimes is null or p_apport_centimes <= 0 or p_apport_centimes > p_prix_centimes
     or p_apport_minimal_centimes is null or p_apport_minimal_centimes < 0
     or p_frais_acquisition_centimes is null or p_frais_acquisition_centimes < 0
     or p_amenagement_centimes is null or p_amenagement_centimes < 0
     or p_charges_centimes is null or p_charges_centimes < 0
     or p_nombre_machines is null or p_nombre_machines < 0
     or p_duree_amortissement_mois is null or p_duree_amortissement_mois < 1
     or p_mois_jeu is null or p_mois_jeu < 0 then
    raise exception 'achat_invalide' using errcode = 'KP400';
  end if;
  if p_largeur_grille is null or p_largeur_grille < 1
     or p_hauteur_grille is null or p_hauteur_grille < 1
     or p_entree_x is null or p_entree_x < 0 or p_entree_x >= p_largeur_grille
     or p_entree_y is null or p_entree_y < 0 or p_entree_y >= p_hauteur_grille then
    raise exception 'grille_invalide' using errcode = 'KP400';
  end if;
  if p_categorie = 'bureau' and p_nombre_machines > 0 then
    raise exception 'bureau_sans_poste' using errcode = 'KP400';
  end if;
  if p_apport_centimes < p_apport_minimal_centimes then
    raise exception 'apport_insuffisant: % pour un minimum de %', p_apport_centimes, p_apport_minimal_centimes
      using errcode = 'KP422';
  end if;

  -- Verrou sur l'entreprise : deux achats ou un achat et une location se mettent en file.
  select c.tresorerie_centimes into v_tresorerie
  from public.companies c
  where c.id = p_company_id
  for update;
  if not found then
    raise exception 'entreprise_introuvable: %', p_company_id using errcode = 'KP404';
  end if;

  -- Ce qui sort de la banque : l'apport, les frais d'achat et l'aménagement (le prêt couvre le reste du prix).
  if v_tresorerie < p_apport_centimes + p_frais_acquisition_centimes + p_amenagement_centimes then
    raise exception 'tresorerie_insuffisante: il manque %',
      p_apport_centimes + p_frais_acquisition_centimes + p_amenagement_centimes - v_tresorerie
      using errcode = 'KP402';
  end if;

  v_pret := p_prix_centimes - p_apport_centimes;
  v_mode := case when v_pret > 0 then 'credit' else 'achat' end;

  -- Prêt immobilier d'abord (512 débit / 164 crédit) : creer_pret revérifie le plafond d'endettement
  -- et la cohérence de l'échéancier, et lève KP422 / KP400 en cas d'écart (tout est alors annulé).
  if v_pret > 0 then
    perform public.creer_pret(
      p_company_id, 'immobilier', v_pret, p_taux_annuel, p_duree_pret_mois, p_mois_jeu,
      p_instant_debut, p_plafond_endettement_centimes, p_echeancier
    );
  end if;

  insert into public.workshops
    (company_id, surface_m2, loyer_mensuel_centimes, batiment_id,
     mode_detention, depot_garantie_centimes, charges_mensuelles_centimes, mois_signature,
     prix_achat_centimes, apport_centimes, mois_achat, duree_amortissement_mois,
     categorie, ville, frais_acquisition_centimes, amenagement_centimes,
     largeur_grille, hauteur_grille, entree_x, entree_y)
  values
    (p_company_id, p_surface_m2, 0, p_batiment_id,
     v_mode, 0, p_charges_centimes, null,
     p_prix_centimes, p_apport_centimes, p_mois_jeu, p_duree_amortissement_mois,
     p_categorie, p_ville, p_frais_acquisition_centimes, p_amenagement_centimes,
     p_largeur_grille, p_hauteur_grille, p_entree_x, p_entree_y)
  returning id into v_workshop_id;

  -- 3D-3 : les postes fournis avec le local sont posés dans le plan (voir signer_bail).
  insert into public.placed_modules (workshop_id, module_type_id, x, y, pivote)
  select v_workshop_id, 'poste_couture_base', 2 + 3 * (i - 1), 1, false
  from generate_series(1, p_nombre_machines) as i,
       public.workshops w
  where w.id = v_workshop_id
    and 3 * i <= w.largeur_grille
    and w.hauteur_grille >= 2;

  -- Achat : 213 (construction, actif) au débit, 512 (banque) au crédit, pour le prix et les frais
  -- d'achat (incorporés au coût de la construction). Avec la mise à disposition du prêt, la banque
  -- ne perd que l'apport et les frais.
  insert into public.ledger_entries
    (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
  values
    (p_company_id, 'achat_local_' || v_workshop_id::text, p_mois_jeu,
     'Achat du local (' || p_batiment_id || ')', '213', 'debit', p_prix_centimes + p_frais_acquisition_centimes),
    (p_company_id, 'achat_local_' || v_workshop_id::text, p_mois_jeu,
     'Achat du local (' || p_batiment_id || ')', '512', 'credit', p_prix_centimes + p_frais_acquisition_centimes);

  -- Aménagement : 2135 au débit, 512 au crédit ; amorti par le moteur à la clôture (681 / 28135).
  if p_amenagement_centimes > 0 then
    insert into public.ledger_entries
      (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
    values
      (p_company_id, 'amenagement_local_' || v_workshop_id::text, p_mois_jeu,
       'Aménagement du local', '2135', 'debit', p_amenagement_centimes),
      (p_company_id, 'amenagement_local_' || v_workshop_id::text, p_mois_jeu,
       'Aménagement du local', '512', 'credit', p_amenagement_centimes);
  end if;

  return v_workshop_id;
end;
$$;
revoke all on function public.acheter_local(uuid, text, integer, bigint, bigint, bigint, bigint, integer, integer, integer, numeric, integer, timestamptz, bigint, jsonb, text, text, bigint, bigint, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.acheter_local(uuid, text, integer, bigint, bigint, bigint, bigint, integer, integer, integer, numeric, integer, timestamptz, bigint, jsonb, text, text, bigint, bigint, integer, integer, integer, integer)
  to service_role;

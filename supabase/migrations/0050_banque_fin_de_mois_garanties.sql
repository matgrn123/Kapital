-- Banque, fusion des chantiers B et D : covenants et appel des sûretés à la fin du mois
-- (fonctionnalites/banque/decisions/B-remboursement.md et D-besoin-garanties.md, « Fusion »).
--
-- 1. loans.manquements_covenants : mois consécutifs de manquement à un covenant (relu chaque mois).
-- 2. workshops.loyer_materiel_centimes : loyer du matériel vendu par un prêteur puis reloué ;
--    il s'ajoute au loyer du local, acheté ou loué.
-- 3. evenements_prets accepte « covenant_avertissement » et « suretes_appelees ».
-- 4. appliquer_prets_du_lot (remplace la version de 0047, appelée par appliquer_pas_entreprise) :
--    - statut : « solde » dès que plus rien n'est dû (y compris une déchéance couverte par les
--      sûretés), « defaut » si la déchéance laisse une dette ;
--    - compteur de manquements ;
--    - constats de covenants (loan_covenant_constats, 0049) et appels de sûretés
--      (loan_suretes_appels, 0049), sans doublon si un lot est rejoué ;
--    - locaux vendus sur hypothèque devenus loués, loyer du matériel reloué, loyer des agencements
--      de boutique reloués.
-- Les stocks saisis (gage des stocks) passent déjà par stocks_matiere / stocks_finis / stocks_boutique.
-- Rejouable : if not exists, contraintes supprimées puis recréées, create or replace.

set statement_timeout = '60s';

-- 1. et 2. Colonnes -----------------------------------------------------------------------------
alter table public.loans add column if not exists manquements_covenants integer not null default 0;
alter table public.workshops add column if not exists loyer_materiel_centimes bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'loans_manquements_covenants_check' and conrelid = 'public.loans'::regclass
  ) then
    alter table public.loans
      add constraint loans_manquements_covenants_check check (manquements_covenants >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'workshops_loyer_materiel_check' and conrelid = 'public.workshops'::regclass
  ) then
    alter table public.workshops
      add constraint workshops_loyer_materiel_check check (loyer_materiel_centimes >= 0);
  end if;
end;
$$;

-- 3. Types d'événements de prêt ----------------------------------------------------------------
alter table public.evenements_prets drop constraint if exists evenements_prets_type_check;
alter table public.evenements_prets
  add constraint evenements_prets_type_check
  check (type in (
    'remboursement_anticipe', 'report', 'impaye', 'incident_efface', 'decheance',
    'covenant_avertissement', 'suretes_appelees'
  ));

-- 4. Ce qu'un lot de pas change aux prêts --------------------------------------------------------
create or replace function public.appliquer_prets_du_lot(p_company_id uuid, p_etat jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_etat jsonb := coalesce(p_etat, '{}'::jsonb);
  v_conflit uuid;
  v_modif jsonb;
begin
  -- Anti-écrasement (0047) : un prêt modifié par une action du joueur après la lecture du lot
  -- fait refuser tout le lot, recalculé au passage suivant.
  select l.id into v_conflit
  from jsonb_to_recordset(coalesce(v_etat->'prets', '[]'::jsonb)) as x(id uuid, version integer)
  join public.loans l on l.id = x.id and l.company_id = p_company_id
  where x.version is not null and l.version <> x.version
  limit 1;
  if v_conflit is not null then
    raise exception 'pas_deja_traite: le prêt % a changé pendant le calcul du pas', v_conflit
      using errcode = 'KP409';
  end if;

  -- Prêts : soldé quand plus rien n'est dû (une déchéance couverte par les sûretés comprise),
  -- en défaut quand la déchéance laisse une dette. Une clé absente garde la valeur en base.
  update public.loans l
  set capital_restant_centimes = x.capital_restant_centimes,
      statut = case
        when x.capital_restant_centimes <= 0 then 'solde'
        when x.mois_jeu_decheance is not null then 'defaut'
        else l.statut
      end,
      capital_base_centimes = coalesce(x.capital_base_centimes, l.capital_base_centimes),
      mois_jeu_base = coalesce(x.mois_jeu_base, l.mois_jeu_base),
      duree_base_mois = coalesce(x.duree_base_mois, l.duree_base_mois),
      premier_numero_base = coalesce(x.premier_numero_base, l.premier_numero_base),
      incidents = coalesce(x.incidents, l.incidents),
      echeances_a_l_heure = coalesce(x.echeances_a_l_heure, l.echeances_a_l_heure),
      reports_accordes = coalesce(x.reports_accordes, l.reports_accordes),
      mois_jeu_decheance = coalesce(x.mois_jeu_decheance, l.mois_jeu_decheance),
      montant_exige_centimes = coalesce(x.montant_exige_centimes, l.montant_exige_centimes),
      manquements_covenants = coalesce(x.manquements_covenants, l.manquements_covenants)
  from jsonb_to_recordset(coalesce(v_etat->'prets', '[]'::jsonb))
    as x(id uuid, capital_restant_centimes bigint, capital_base_centimes bigint, mois_jeu_base integer,
         duree_base_mois integer, premier_numero_base integer, incidents integer,
         echeances_a_l_heure integer, reports_accordes integer, mois_jeu_decheance integer,
         montant_exige_centimes bigint, manquements_covenants integer)
  where l.id = x.id and l.company_id = p_company_id;

  update public.loan_schedules s
  set statut = 'payee'
  from jsonb_to_recordset(coalesce(v_etat->'echeances_payees', '[]'::jsonb))
    as x(loan_id uuid, numero integer)
  where s.loan_id = x.loan_id
    and s.numero = x.numero
    and exists (
      select 1 from public.loans l where l.id = s.loan_id and l.company_id = p_company_id
    );

  -- Échéanciers recalculés par la clôture (échéance impayée, décalée d'un mois).
  for v_modif in
    select e from jsonb_array_elements(coalesce(v_etat->'echeanciers_modifies', '[]'::jsonb)) as e
  loop
    perform public.remplacer_echeancier_pret(p_company_id, v_modif);
  end loop;

  -- Événements ; un lot rejoué ne les double pas.
  insert into public.evenements_prets (company_id, loan_id, cle, type, mois_jeu, detail)
  select p_company_id, x.loan_id, x.cle, x.type, x.mois_jeu, coalesce(x.detail, '{}'::jsonb)
  from jsonb_to_recordset(coalesce(v_etat->'evenements_prets', '[]'::jsonb))
    as x(cle text, loan_id uuid, type text, mois_jeu integer, detail jsonb)
  where exists (select 1 from public.loans l where l.id = x.loan_id and l.company_id = p_company_id)
  on conflict (company_id, cle) do nothing;

  -- Constats des covenants du mois (0049).
  insert into public.loan_covenant_constats
    (loan_id, company_id, mois_jeu, type, seuil, valeur, marge, statut, manquements_consecutifs, consequence)
  select x.loan_id, p_company_id, x.mois_jeu, x.type, x.seuil, x.valeur, x.marge, x.statut,
         x.manquements_consecutifs, x.consequence
  from jsonb_to_recordset(coalesce(v_etat->'covenants_constats', '[]'::jsonb))
    as x(loan_id uuid, mois_jeu integer, type text, seuil numeric, valeur numeric, marge numeric,
         statut text, manquements_consecutifs integer, consequence text)
  where exists (select 1 from public.loans l where l.id = x.loan_id and l.company_id = p_company_id)
  on conflict (loan_id, mois_jeu, type) do nothing;

  -- Sûretés appelées après une déchéance (0049).
  insert into public.loan_suretes_appels
    (loan_id, company_id, mois_jeu, type, montant_realise_centimes, montant_impute_centimes,
     perte_centimes, restitue_centimes, reste_du_apres_centimes, message)
  select x.loan_id, p_company_id, x.mois_jeu, x.type, x.montant_realise_centimes, x.montant_impute_centimes,
         x.perte_centimes, x.restitue_centimes, x.reste_du_apres_centimes, x.message
  from jsonb_to_recordset(coalesce(v_etat->'suretes_appels', '[]'::jsonb))
    as x(loan_id uuid, mois_jeu integer, type text, montant_realise_centimes bigint,
         montant_impute_centimes bigint, perte_centimes bigint, restitue_centimes bigint,
         reste_du_apres_centimes bigint, message text)
  where exists (select 1 from public.loans l where l.id = x.loan_id and l.company_id = p_company_id)
  on conflict (loan_id, mois_jeu, type) do nothing;

  -- Locaux : vendu sur hypothèque, le local devient loué à son acheteur (le prix de vente et la
  -- sortie du bilan sont dans les écritures) ; le matériel vendu puis reloué ajoute son loyer.
  update public.workshops w
  set mode_detention = case when x.devient_loue is not null then 'bail' else w.mode_detention end,
      loyer_mensuel_centimes = case
        when x.devient_loue is not null then (x.devient_loue->>'loyer_mensuel_centimes')::bigint
        else w.loyer_mensuel_centimes
      end,
      charges_mensuelles_centimes = case
        when x.devient_loue is not null then (x.devient_loue->>'charges_mensuelles_centimes')::bigint
        else w.charges_mensuelles_centimes
      end,
      depot_garantie_centimes = case when x.devient_loue is not null then 0 else w.depot_garantie_centimes end,
      mois_signature = case
        when x.devient_loue is not null then (x.devient_loue->>'mois_signature')::integer
        else w.mois_signature
      end,
      mois_fin = case when x.devient_loue is not null then null else w.mois_fin end,
      loyer_materiel_centimes = w.loyer_materiel_centimes + greatest(coalesce(x.loyer_materiel_ajoute_centimes, 0), 0)
  from jsonb_to_recordset(coalesce(v_etat->'locaux_garanties', '[]'::jsonb))
    as x(id uuid, loyer_materiel_ajoute_centimes bigint, devient_loue jsonb)
  where w.id = x.id and w.company_id = p_company_id;

  -- Boutiques : agencements vendus puis reloués, leur loyer s'ajoute à celui de la boutique.
  update public.points_de_vente p
  set loyer_mensuel_centimes = p.loyer_mensuel_centimes + greatest(coalesce(x.loyer_ajoute_centimes, 0), 0)
  from jsonb_to_recordset(coalesce(v_etat->'points_de_vente_garanties', '[]'::jsonb))
    as x(id uuid, loyer_ajoute_centimes bigint)
  where p.id = x.id and p.company_id = p_company_id;
end;
$$;
revoke all on function public.appliquer_prets_du_lot(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.appliquer_prets_du_lot(uuid, jsonb) to service_role;

-- 0047 : banque, chantier B (remboursement anticipé, report d'échéance, incidents de paiement).
-- Décisions : fonctionnalites/banque/decisions/B-remboursement.md (9 décembre 2026).
--
-- Tous les chiffres sont calculés par le moteur (fonctionnalites/banque/regles/remboursement) à
-- partir des paramètres pret_anticipe_*, pret_report_*, pret_incident_* ; la base enregistre,
-- en une transaction, ce que le moteur a décidé, et revérifie sous verrou ce qui peut changer
-- entre le calcul et l'enregistrement (version du prêt, capital restant, trésorerie).
--
-- 1. loans : l'échéancier « en cours » (capital, mois de départ, durée, premier numéro), recalculé
--    après chaque opération ; les impayés en cours et les échéances payées à l'heure depuis ; les
--    reports accordés ; la déchéance du terme (mois, somme exigée) ; une version, augmentée par
--    chaque action du joueur. Colonnes vides = échéancier d'origine, comme avant.
-- 2. loan_schedules.statut accepte « reportee » et « impayee » (l'échéance décalée garde sa trace).
-- 3. evenements_prets : la vie des prêts (remboursement anticipé, report, impayé, effacement,
--    déchéance), lue par le bandeau d'incidents de l'onglet « Ma dette ». Écriture serveur
--    uniquement (comme 0017) ; chaque société ne lit que ses événements.
-- 4. remplacer_echeancier_pret : réécrit les échéances à venir d'un prêt (fonction interne).
-- 5. appliquer_prets_du_lot : ce qu'un lot de pas change aux prêts (fonction interne) : refuse le
--    lot si une action a modifié un prêt après sa lecture (KP409, le lot est recalculé au passage
--    suivant), puis capital, échéancier en cours, compteurs, statut (« solde », « defaut »),
--    échéances payées, échéanciers recalculés (impayés) et événements.
-- 6. appliquer_pas_entreprise : identique à 0045, sauf le bloc « Prêts » remplacé par l'appel à
--    appliquer_prets_du_lot. La charge utile d'avant 0047 (prets = id + capital) marche toujours.
-- 7. appliquer_operation_pret : remboursement anticipé ou report demandé par le joueur. Verrou sur
--    la société et le prêt, contrôle de la version et du capital lus par la route, contrôle de la
--    trésorerie (un remboursement anticipé ne crée jamais de découvert), cohérence de l'écriture
--    avec le capital (mouvement du 164), puis écriture, prêt, échéancier, événement.
--
-- Comptes : 164 (capital), 661 (intérêts, intérêts capitalisés), 668 (indemnité de remboursement
-- anticipé, pénalité de retard, indemnité de déchéance), 627 (frais de report), 512 (banque).

set statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. Prêts : échéancier en cours, impayés, reports, déchéance, version
-- ---------------------------------------------------------------------------

alter table public.loans add column if not exists version integer not null default 0;
alter table public.loans add column if not exists capital_base_centimes bigint;
alter table public.loans add column if not exists mois_jeu_base integer;
alter table public.loans add column if not exists duree_base_mois integer;
alter table public.loans add column if not exists premier_numero_base integer;
alter table public.loans add column if not exists incidents integer not null default 0;
alter table public.loans add column if not exists echeances_a_l_heure integer not null default 0;
alter table public.loans add column if not exists reports_accordes integer not null default 0;
alter table public.loans add column if not exists mois_jeu_decheance integer;
alter table public.loans add column if not exists montant_exige_centimes bigint;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'loans_compteurs_b_check' and conrelid = 'public.loans'::regclass
  ) then
    alter table public.loans
      add constraint loans_compteurs_b_check check (
        version >= 0 and incidents >= 0 and echeances_a_l_heure >= 0 and reports_accordes >= 0
        and (duree_base_mois is null or duree_base_mois >= 0)
        and (premier_numero_base is null or premier_numero_base >= 1)
      );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Échéances reportées ou impayées
-- ---------------------------------------------------------------------------

alter table public.loan_schedules drop constraint if exists loan_schedules_statut_check;
alter table public.loan_schedules
  add constraint loan_schedules_statut_check
  check (statut in ('a_venir', 'payee', 'reportee', 'impayee'));

-- ---------------------------------------------------------------------------
-- 3. Événements des prêts
-- ---------------------------------------------------------------------------

create table if not exists public.evenements_prets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  loan_id uuid not null references public.loans(id) on delete cascade,
  -- Clé d'idempotence, unique par société : rejouer un lot ne double pas un événement.
  cle text not null,
  type text not null check (type in ('remboursement_anticipe', 'report', 'impaye', 'incident_efface', 'decheance')),
  mois_jeu integer not null,
  detail jsonb not null default '{}'::jsonb,
  cree_le timestamptz not null default now(),
  unique (company_id, cle)
);
create index if not exists evenements_prets_company_idx on public.evenements_prets(company_id, cree_le desc);
create index if not exists evenements_prets_loan_idx on public.evenements_prets(loan_id);

alter table public.evenements_prets enable row level security;
drop policy if exists "evenements_prets_select_own" on public.evenements_prets;
create policy "evenements_prets_select_own"
  on public.evenements_prets for select
  using (exists (select 1 from public.companies c where c.id = evenements_prets.company_id and c.owner_profile_id = auth.uid()));
-- Aucune politique d'insertion ni de modification : seul le serveur (clé de service) écrit.
revoke insert, update, delete on public.evenements_prets from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Réécrire les échéances à venir d'un prêt
-- ---------------------------------------------------------------------------
-- p_modif : { loan_id, depuis_numero, numero_marque, statut_marque, lignes: [{ numero, mois_jeu,
-- mensualite_centimes, interets_centimes, amortissement_centimes, capital_restant_apres_centimes }] }
-- L'échéance marquée (reportée ou impayée) garde sa ligne ; les lignes à venir à partir de
-- depuis_numero sont remplacées. L'instant prévu suit le mois de jeu, à partir de l'instant de
-- l'échéance de référence (la marquée, sinon la première remplacée).

create or replace function public.remplacer_echeancier_pret(p_company_id uuid, p_modif jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan uuid := (p_modif->>'loan_id')::uuid;
  v_depuis integer := (p_modif->>'depuis_numero')::integer;
  v_marque integer := nullif(p_modif->>'numero_marque', '')::integer;
  v_statut text := nullif(p_modif->>'statut_marque', '');
  v_ref_instant timestamptz;
  v_ref_mois integer;
  v_premier_mois integer;
begin
  if v_loan is null or v_depuis is null or v_depuis < 1 then
    raise exception 'echeancier_invalide: %', p_modif using errcode = 'KP400';
  end if;
  if not exists (select 1 from public.loans l where l.id = v_loan and l.company_id = p_company_id) then
    raise exception 'pret_introuvable: %', v_loan using errcode = 'KP404';
  end if;
  if v_marque is not null and (v_statut is null or v_statut not in ('reportee', 'impayee')) then
    raise exception 'statut_marque_invalide: %', v_statut using errcode = 'KP400';
  end if;

  select s.instant_prevu, s.mois_jeu into v_ref_instant, v_ref_mois
  from public.loan_schedules s
  where s.loan_id = v_loan and s.numero = coalesce(v_marque, v_depuis) and s.mois_jeu is not null;

  if v_marque is not null then
    update public.loan_schedules
       set statut = v_statut
     where loan_id = v_loan and numero = v_marque and statut = 'a_venir';
  end if;

  delete from public.loan_schedules
   where loan_id = v_loan and numero >= v_depuis and statut = 'a_venir';

  select min(x.mois_jeu) into v_premier_mois
  from jsonb_to_recordset(coalesce(p_modif->'lignes', '[]'::jsonb)) as x(mois_jeu integer);

  insert into public.loan_schedules
    (loan_id, numero, mensualite_centimes, interets_centimes, amortissement_centimes,
     capital_restant_apres_centimes, instant_prevu, mois_jeu)
  select v_loan, x.numero, x.mensualite_centimes, x.interets_centimes, x.amortissement_centimes,
         x.capital_restant_apres_centimes,
         case
           when v_ref_instant is not null then v_ref_instant + make_interval(months => x.mois_jeu - v_ref_mois)
           else now() + make_interval(months => x.mois_jeu - v_premier_mois + 1)
         end,
         x.mois_jeu
  from jsonb_to_recordset(coalesce(p_modif->'lignes', '[]'::jsonb))
    as x(numero integer, mois_jeu integer, mensualite_centimes bigint, interets_centimes bigint,
         amortissement_centimes bigint, capital_restant_apres_centimes bigint);
end;
$$;
revoke all on function public.remplacer_echeancier_pret(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.remplacer_echeancier_pret(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Ce qu'un lot de pas change aux prêts
-- ---------------------------------------------------------------------------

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
  -- Anti-écrasement : un remboursement anticipé ou un report enregistré après la lecture du lot
  -- a augmenté la version du prêt. Le lot entier est refusé (rien n'est écrit) et sera recalculé
  -- au passage suivant, à partir du prêt à jour.
  select l.id into v_conflit
  from jsonb_to_recordset(coalesce(v_etat->'prets', '[]'::jsonb)) as x(id uuid, version integer)
  join public.loans l on l.id = x.id and l.company_id = p_company_id
  where x.version is not null and l.version <> x.version
  limit 1;
  if v_conflit is not null then
    raise exception 'pas_deja_traite: le prêt % a changé pendant le calcul du pas', v_conflit
      using errcode = 'KP409';
  end if;

  -- Prêts : capital restant, échéancier en cours, compteurs ; soldé quand il n'y a plus rien à
  -- rembourser, en défaut à la déchéance du terme. Une clé absente garde la valeur en base.
  update public.loans l
  set capital_restant_centimes = x.capital_restant_centimes,
      statut = case
        when x.mois_jeu_decheance is not null then 'defaut'
        when x.capital_restant_centimes <= 0 then 'solde'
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
      montant_exige_centimes = coalesce(x.montant_exige_centimes, l.montant_exige_centimes)
  from jsonb_to_recordset(coalesce(v_etat->'prets', '[]'::jsonb))
    as x(id uuid, capital_restant_centimes bigint, capital_base_centimes bigint, mois_jeu_base integer,
         duree_base_mois integer, premier_numero_base integer, incidents integer,
         echeances_a_l_heure integer, reports_accordes integer, mois_jeu_decheance integer,
         montant_exige_centimes bigint)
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

  -- Événements (impayé, effacement, déchéance) ; un lot rejoué ne les double pas.
  insert into public.evenements_prets (company_id, loan_id, cle, type, mois_jeu, detail)
  select p_company_id, x.loan_id, x.cle, x.type, x.mois_jeu, coalesce(x.detail, '{}'::jsonb)
  from jsonb_to_recordset(coalesce(v_etat->'evenements_prets', '[]'::jsonb))
    as x(cle text, loan_id uuid, type text, mois_jeu integer, detail jsonb)
  where exists (select 1 from public.loans l where l.id = x.loan_id and l.company_id = p_company_id)
  on conflict (company_id, cle) do nothing;
end;
$$;
revoke all on function public.appliquer_prets_du_lot(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.appliquer_prets_du_lot(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Remboursement anticipé ou report demandé par le joueur
-- ---------------------------------------------------------------------------
-- p_operation : {
--   type: 'remboursement_anticipe' | 'report',
--   sortie_tresorerie: centimes prélevés sur le compte (contrôlés pour un remboursement anticipé),
--   ecriture: { id, mois_jeu, libelle, lignes: [{ compte, sens, montant }] } ou null,
--   pret: état du prêt après l'opération (mêmes clés que appliquer_prets_du_lot, version comprise),
--   echeancier: { loan_id, depuis_numero, numero_marque, statut_marque, lignes } ,
--   evenement: { cle, type, mois_jeu, detail }
-- }
-- Rend la nouvelle version du prêt.

create or replace function public.appliquer_operation_pret(
  p_company_id uuid,
  p_loan_id uuid,
  p_version_attendue integer,
  p_capital_avant bigint,
  p_operation jsonb
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := p_operation->>'type';
  v_treso bigint;
  v_pret public.loans%rowtype;
  v_nouvelle integer;
  v_capital_apres bigint := (p_operation->'pret'->>'capital_restant_centimes')::bigint;
  v_mouvement_164 bigint;
  v_sortie bigint := coalesce((p_operation->>'sortie_tresorerie')::bigint, 0);
  v_ecriture jsonb := p_operation->'ecriture';
begin
  if v_type is null or v_type not in ('remboursement_anticipe', 'report') then
    raise exception 'operation_invalide: %', v_type using errcode = 'KP400';
  end if;
  if v_capital_apres is null or v_capital_apres < 0 then
    raise exception 'capital_invalide: %', v_capital_apres using errcode = 'KP400';
  end if;

  -- Verrou sur la société (comme appliquer_pas_entreprise : les deux se mettent en file), puis le prêt.
  select c.tresorerie_centimes into v_treso
  from public.companies c
  where c.id = p_company_id
  for update;
  if not found then
    raise exception 'entreprise_introuvable: %', p_company_id using errcode = 'KP404';
  end if;

  select * into v_pret
  from public.loans l
  where l.id = p_loan_id and l.company_id = p_company_id
  for update;
  if not found then
    raise exception 'pret_introuvable: %', p_loan_id using errcode = 'KP404';
  end if;
  if v_pret.statut <> 'actif' then
    raise exception 'pret_inactif: %', v_pret.statut using errcode = 'KP422';
  end if;
  if v_pret.version <> p_version_attendue or v_pret.capital_restant_centimes <> p_capital_avant then
    raise exception 'pret_modifie: version % (attendue %), capital % (attendu %)',
      v_pret.version, p_version_attendue, v_pret.capital_restant_centimes, p_capital_avant
      using errcode = 'KP409';
  end if;
  if v_type = 'remboursement_anticipe' and v_treso - v_sortie < 0 then
    raise exception 'tresorerie_insuffisante: % pour %', v_treso, v_sortie using errcode = 'KP422';
  end if;

  -- L'écriture explique exactement la variation du capital : capital avant − après = 164 débit − crédit.
  select coalesce(sum(case when x.sens = 'debit' then x.montant else -x.montant end), 0)
    into v_mouvement_164
  from jsonb_to_recordset(coalesce(v_ecriture->'lignes', '[]'::jsonb)) as x(compte text, sens text, montant bigint)
  where x.compte = '164';
  if v_pret.capital_restant_centimes - v_capital_apres <> v_mouvement_164 then
    raise exception 'ecriture_incoherente: capital % → %, mouvement du 164 %',
      v_pret.capital_restant_centimes, v_capital_apres, v_mouvement_164 using errcode = 'KP400';
  end if;

  -- Écriture (une seule instruction : le trigger d'équilibre vérifie l'écriture complète, celui
  -- de trésorerie met à jour la banque).
  if v_ecriture is not null and jsonb_typeof(v_ecriture) = 'object' then
    insert into public.ledger_entries
      (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
    select p_company_id, v_ecriture->>'id', (v_ecriture->>'mois_jeu')::integer, v_ecriture->>'libelle',
           x.compte, x.sens, x.montant
    from jsonb_to_recordset(coalesce(v_ecriture->'lignes', '[]'::jsonb)) as x(compte text, sens text, montant bigint);
  end if;

  v_nouvelle := v_pret.version + 1;
  update public.loans l
  set capital_restant_centimes = v_capital_apres,
      statut = case when v_capital_apres <= 0 then 'solde' else l.statut end,
      capital_base_centimes = coalesce((p_operation->'pret'->>'capital_base_centimes')::bigint, l.capital_base_centimes),
      mois_jeu_base = coalesce((p_operation->'pret'->>'mois_jeu_base')::integer, l.mois_jeu_base),
      duree_base_mois = coalesce((p_operation->'pret'->>'duree_base_mois')::integer, l.duree_base_mois),
      premier_numero_base = coalesce((p_operation->'pret'->>'premier_numero_base')::integer, l.premier_numero_base),
      reports_accordes = coalesce((p_operation->'pret'->>'reports_accordes')::integer, l.reports_accordes),
      version = v_nouvelle
  where l.id = p_loan_id;

  if jsonb_typeof(p_operation->'echeancier') = 'object' then
    perform public.remplacer_echeancier_pret(p_company_id, p_operation->'echeancier');
  end if;

  if jsonb_typeof(p_operation->'evenement') = 'object' then
    insert into public.evenements_prets (company_id, loan_id, cle, type, mois_jeu, detail)
    values (
      p_company_id,
      p_loan_id,
      p_operation->'evenement'->>'cle',
      p_operation->'evenement'->>'type',
      (p_operation->'evenement'->>'mois_jeu')::integer,
      coalesce(p_operation->'evenement'->'detail', '{}'::jsonb)
    )
    on conflict (company_id, cle) do nothing;
  end if;

  return v_nouvelle;
end;
$$;
revoke all on function public.appliquer_operation_pret(uuid, uuid, integer, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.appliquer_operation_pret(uuid, uuid, integer, bigint, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 6. Application atomique d'un pas (remplace la version de 0045 ; seul le bloc « Prêts » change :
--    il appelle appliquer_prets_du_lot)
-- ---------------------------------------------------------------------------

create or replace function public.appliquer_pas_entreprise(
  p_company_id uuid,
  p_pas_attendu integer,
  p_etat jsonb,
  p_nb_pas integer default 1
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trouve boolean;
  v_pas integer;
  v_etat jsonb := coalesce(p_etat, '{}'::jsonb);
  -- T3 : le lot clôt un mois quand la charge utile porte mois_decouvert_consecutifs
  -- (stockageSupabase.chargeUtileDepuisLot ne le renseigne que si le lot a clos un mois).
  v_cloture boolean := (coalesce(p_etat, '{}'::jsonb)->'entreprise') ? 'mois_decouvert_consecutifs';
  -- T3 : instant réel de la fin du lot (orchestrateur) ; à défaut (code d'avant 0045), now().
  v_fin_lot timestamptz := coalesce(nullif(coalesce(p_etat, '{}'::jsonb)->>'instant_fin_lot', '')::timestamptz, now());
begin
  if p_nb_pas is null or p_nb_pas < 1 then
    raise exception 'nb_pas_invalide: %', p_nb_pas using errcode = 'KP400';
  end if;

  -- Verrou sur l'entreprise : deux traitements simultanés se mettent en file.
  select true, c.pas_traites into v_trouve, v_pas
  from public.companies c
  where c.id = p_company_id
  for update;

  if v_trouve is not true then
    raise exception 'entreprise_introuvable: %', p_company_id using errcode = 'KP404';
  end if;

  if v_pas is distinct from p_pas_attendu then
    raise exception 'pas_deja_traite: attendu %, trouvé %', p_pas_attendu, v_pas
      using errcode = 'KP409';
  end if;

  -- Écritures comptables (une seule instruction : le trigger d'équilibre vérifie
  -- chaque écriture complète, celui de trésorerie met à jour la banque).
  insert into public.ledger_entries
    (company_id, ecriture_id, mois_jeu, libelle, compte, sens, montant_centimes)
  select p_company_id, x.ecriture_id, x.mois_jeu, x.libelle, x.compte, x.sens, x.montant_centimes
  from jsonb_to_recordset(coalesce(v_etat->'ecritures', '[]'::jsonb))
    as x(ecriture_id text, mois_jeu integer, libelle text, compte text, sens text, montant_centimes bigint);

  -- Stocks de matières
  insert into public.material_stock
    (company_id, material_id, quantite, valeur_totale_centimes, mise_a_jour_le)
  select p_company_id, x.material_id, x.quantite, x.valeur_totale_centimes, now()
  from jsonb_to_recordset(coalesce(v_etat->'stocks_matiere', '[]'::jsonb))
    as x(material_id text, quantite numeric, valeur_totale_centimes bigint)
  on conflict (company_id, material_id) do update
    set quantite = excluded.quantite,
        valeur_totale_centimes = excluded.valeur_totale_centimes,
        mise_a_jour_le = now();

  -- Stocks de produits finis
  insert into public.product_stock
    (company_id, product_id, quantite_pieces, valeur_totale_centimes, mise_a_jour_le)
  select p_company_id, x.product_id, x.quantite_pieces, x.valeur_totale_centimes, now()
  from jsonb_to_recordset(coalesce(v_etat->'stocks_finis', '[]'::jsonb))
    as x(product_id text, quantite_pieces integer, valeur_totale_centimes bigint)
  on conflict (company_id, product_id) do update
    set quantite_pieces = excluded.quantite_pieces,
        valeur_totale_centimes = excluded.valeur_totale_centimes,
        mise_a_jour_le = now();

  -- Prêts (0047, chantier B) : capital, échéancier en cours, impayés, déchéance, échéances payées,
  -- échéanciers recalculés et événements ; refuse le lot si un prêt a changé depuis sa lecture.
  perform public.appliquer_prets_du_lot(p_company_id, v_etat);

  -- Marque
  if jsonb_typeof(v_etat->'marque') = 'object' then
    insert into public.brand_state (company_id, notoriete, desirabilite, mise_a_jour_le)
    values (
      p_company_id,
      (v_etat->'marque'->>'notoriete')::numeric,
      (v_etat->'marque'->>'desirabilite')::numeric,
      now()
    )
    on conflict (company_id) do update
      set notoriete = excluded.notoriete,
          desirabilite = excluded.desirabilite,
          mise_a_jour_le = now();
  end if;

  -- Commandes livrées pendant ce pas
  update public.purchase_orders
  set statut = 'livree'
  where company_id = p_company_id
    and id in (
      select (j)::uuid from jsonb_array_elements_text(coalesce(v_etat->'commandes_matiere_livrees', '[]'::jsonb)) as j
    );

  update public.production_orders
  set statut = 'livree'
  where company_id = p_company_id
    and id in (
      select (j)::uuid from jsonb_array_elements_text(coalesce(v_etat->'ordres_faconnier_livres', '[]'::jsonb)) as j
    );

  -- État du mois en cours : conservé entre deux pas, supprimé à la clôture du mois
  if jsonb_typeof(v_etat->'cumul') = 'object' then
    insert into public.etat_mois_entreprise (company_id, mois, cumul, mis_a_jour_le)
    values (p_company_id, (v_etat->'cumul'->>'mois')::integer, v_etat->'cumul', now())
    on conflict (company_id) do update
      set mois = excluded.mois, cumul = excluded.cumul, mis_a_jour_le = now();
  else
    delete from public.etat_mois_entreprise where company_id = p_company_id;
  end if;

  -- T3 (remplace 3D-5) : le plan d'aménagement prévu s'applique à l'heure prévue, local par
  -- local : workshops.plan_prevu_le (sauvegarde + amenagement_delai_heures, 2 h) atteint à la fin
  -- du lot. Un plan prévu sans heure (enregistré avant 0045) s'applique, comme avant, à la
  -- clôture du mois. Le plan en service est remplacé par le plan prévu, qui devient actif.
  -- Fait AVANT la fin de bail : un local libéré emporte ses modules.
  delete from public.placed_modules pm
   using public.workshops w
   where pm.workshop_id = w.id
     and w.company_id = p_company_id
     and w.plan_prevu_mois is not null
     and ((w.plan_prevu_le is not null and w.plan_prevu_le <= v_fin_lot)
          or (w.plan_prevu_le is null and v_cloture))
     and pm.statut = 'actif';

  update public.placed_modules pm
     set statut = 'actif'
    from public.workshops w
   where pm.workshop_id = w.id
     and w.company_id = p_company_id
     and w.plan_prevu_mois is not null
     and ((w.plan_prevu_le is not null and w.plan_prevu_le <= v_fin_lot)
          or (w.plan_prevu_le is null and v_cloture))
     and pm.statut = 'prevu';

  update public.workshops w
     set plan_prevu_mois = null,
         plan_prevu_le = null,
         plan_prevu_cout_centimes = 0
   where w.company_id = p_company_id
     and w.plan_prevu_mois is not null
     and ((w.plan_prevu_le is not null and w.plan_prevu_le <= v_fin_lot)
          or (w.plan_prevu_le is null and v_cloture));

  -- Fin de bail (AE-5), local par local (3D-7) : l'écriture de restitution du dépôt porte l'id du
  -- local libéré à la fin (« bail_restitution_<mois>_<société>_<local> », moteur ecritureRestitutionDepot).
  -- Seul ce local disparaît (avec ses modules posés) ; les autres locaux et les écritures restent.
  delete from public.workshops w
   where w.company_id = p_company_id
     and exists (
       select 1
       from jsonb_to_recordset(coalesce(v_etat->'ecritures', '[]'::jsonb)) as x(ecriture_id text)
       where x.ecriture_id like 'bail_restitution\_%'
         and right(x.ecriture_id, length(w.id::text) + 1) = '_' || w.id::text
     );

  -- Compatibilité : une restitution à l'ancien format (« bail_restitution_<mois>_<société> », sans
  -- local) libère les locaux loués dont le bail est fini à ce mois-là, comme avant 3D-7.
  delete from public.workshops w
   where w.company_id = p_company_id
     and w.mode_detention = 'bail'
     and exists (
       select 1
       from jsonb_to_recordset(coalesce(v_etat->'ecritures', '[]'::jsonb)) as x(ecriture_id text, mois_jeu integer)
       where x.ecriture_id = 'bail_restitution_' || x.mois_jeu::text || '_' || p_company_id::text
         and w.mois_fin is not null
         and w.mois_fin <= x.mois_jeu
     );

  -- Entreprise : statut, découvert consécutif, étape, compteurs de progression
  -- et compteur de pas (en dernier). L'étape ne redescend jamais (greatest).
  update public.companies
  set statut = coalesce(v_etat->'entreprise'->>'statut', statut),
      mois_decouvert_consecutifs = coalesce(
        (v_etat->'entreprise'->>'mois_decouvert_consecutifs')::integer,
        mois_decouvert_consecutifs
      ),
      etape = greatest(
        etape,
        coalesce((v_etat->'entreprise'->>'etape')::smallint, etape)
      ),
      pieces_vendues_total = coalesce(
        (v_etat->'entreprise'->>'pieces_vendues_total')::bigint,
        pieces_vendues_total
      ),
      chiffre_affaires_cumule_ht_centimes = coalesce(
        (v_etat->'entreprise'->>'chiffre_affaires_cumule_ht_centimes')::bigint,
        chiffre_affaires_cumule_ht_centimes
      ),
      pas_traites = p_pas_attendu + p_nb_pas
  where id = p_company_id;

  return p_pas_attendu + p_nb_pas;
end;
$$;
revoke all on function public.appliquer_pas_entreprise(uuid, integer, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.appliquer_pas_entreprise(uuid, integer, jsonb, integer)
  to service_role;

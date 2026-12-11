-- 0050 : réseaux sociaux (ticket « Réseaux sociaux », validé le 9 déc. 2026).
--
-- 1. brand_state.notoriete_reseaux : la part de la notoriété gagnée sur les réseaux sociaux qui
--    s'efface vite (comprise dans notoriete). 0 par défaut ; vide pour une ligne créée par un pas
--    qui n'en porte pas (lu comme 0).
-- 2. appliquer_pas_entreprise : identique à la version de 0048, sauf le bloc « Marque », qui
--    enregistre aussi cette part quand la charge utile en porte une.

set statement_timeout = '60s';

alter table public.brand_state add column if not exists notoriete_reseaux numeric default 0;

-- ---------------------------------------------------------------------------
-- Application atomique d'un pas (remplace la version de 0048 ; seul le bloc « Marque » change)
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

  -- Prêts : capital restant, et prêt soldé quand il n'y a plus rien à rembourser
  update public.loans l
  set capital_restant_centimes = x.capital_restant_centimes,
      statut = case when x.capital_restant_centimes <= 0 then 'solde' else l.statut end
  from jsonb_to_recordset(coalesce(v_etat->'prets', '[]'::jsonb))
    as x(id uuid, capital_restant_centimes bigint)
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

  -- Marque
  if jsonb_typeof(v_etat->'marque') = 'object' then
    insert into public.brand_state (company_id, notoriete, desirabilite, image, disponibilite, notoriete_reseaux, mise_a_jour_le)
    values (
      p_company_id,
      (v_etat->'marque'->>'notoriete')::numeric,
      (v_etat->'marque'->>'desirabilite')::numeric,
      case when jsonb_typeof(v_etat->'marque'->'image') = 'object' then v_etat->'marque'->'image' end,
      case when jsonb_typeof(v_etat->'marque'->'disponibilite') = 'object' then v_etat->'marque'->'disponibilite' end,
      case when jsonb_typeof(v_etat->'marque'->'notoriete_reseaux') = 'number' then (v_etat->'marque'->>'notoriete_reseaux')::numeric end,
      now()
    )
    on conflict (company_id) do update
      set notoriete = excluded.notoriete,
          desirabilite = excluded.desirabilite,
          -- 0047 : l'image n'est remplacée que si la charge utile en porte une.
          image = coalesce(excluded.image, public.brand_state.image),
          -- 0048 : les ruptures du mois ne sont remplacées qu'à la clôture (charge utile qui en porte).
          disponibilite = coalesce(excluded.disponibilite, public.brand_state.disponibilite),
          -- 0050 : la notoriété éphémère n'est remplacée que si la charge utile en porte une.
          notoriete_reseaux = coalesce(excluded.notoriete_reseaux, public.brand_state.notoriete_reseaux),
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

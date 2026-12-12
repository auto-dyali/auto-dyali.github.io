-- =====================================================================
-- AUTO DYALI — PRÉCHECK 0048 (LECTURE SEULE)
-- RPC admin manquantes en Production. Sur Staging elles existent déjà :
-- le précheck l'indique sans échouer.
-- =====================================================================
do $$
declare
  v_missing text[] := array[]::text[];
  v_presentes text := '';
  v_tbl record;
  v_fn record;
begin
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='is_saas_admin') then
    v_missing := array_append(v_missing, 'is_saas_admin');
  end if;
  if to_regtype('public.user_role') is null then v_missing := array_append(v_missing, 'type user_role'); end if;
  for v_tbl in select * from (values ('establishments'),('permissions'),('plan_features'),('invitations'),('subscriptions'),('audit_log')) as v(nom)
  loop
    if to_regclass('public.' || v_tbl.nom) is null then v_missing := array_append(v_missing, v_tbl.nom); end if;
  end loop;
  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='establishments' and column_name='complementary_contacts'
  ) then
    v_missing := array_append(v_missing, 'establishments.complementary_contacts');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'PRÉCHECK 0048 ÉCHEC : %', array_to_string(v_missing, ', ');
  end if;

  -- État actuel des trois fonctions (informatif : absentes = à créer).
  for v_fn in
    select * from (values ('admin_update_establishment'),('admin_set_permissions'),('admin_get_abonne_details')) as v(n)
  loop
    if exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname=v_fn.n) then
      v_presentes := v_presentes || v_fn.n || ' ';
    end if;
  end loop;
  if v_presentes <> '' then
    raise notice 'PRÉCHECK 0048 (info) : déjà présentes (create or replace sans effet) : %', v_presentes;
  else
    raise notice 'PRÉCHECK 0048 OK : dépendances présentes, les trois RPC seront créées.';
  end if;
end $$;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments, pg_get_function_result(p.oid) as retour
  from pg_proc p
 where p.pronamespace='public'::regnamespace
   and p.proname in ('admin_update_establishment','admin_set_permissions','admin_get_abonne_details')
 order by 1;

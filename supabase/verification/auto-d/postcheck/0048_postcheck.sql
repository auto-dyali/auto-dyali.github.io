-- =====================================================================
-- AUTO DYALI — POSTCHECK 0048 (LECTURE SEULE)
-- =====================================================================
do $$
declare
  v_cible record;
  v_def text;
begin
  for v_cible in
    select * from (values
      ('admin_update_establishment', 'uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text', 'jsonb'),
      ('admin_set_permissions', 'uuid,user_role,jsonb', 'jsonb'),
      ('admin_get_abonne_details', 'uuid', 'jsonb')
    ) as t(nom, args, retour)
  loop
    if to_regprocedure(format('public.%s(%s)', v_cible.nom, v_cible.args)) is null then
      raise exception 'POSTCHECK 0048 ÉCHEC : % absente ou signature inattendue.', v_cible.nom;
    end if;
    if not has_function_privilege('authenticated',
         format('public.%s(%s)', v_cible.nom, v_cible.args), 'execute') then
      raise exception 'POSTCHECK 0048 ÉCHEC : authenticated ne peut pas exécuter %.', v_cible.nom;
    end if;
  end loop;

  select pg_get_functiondef(oid) into v_def
    from pg_proc where pronamespace='public'::regnamespace and proname='admin_get_abonne_details';
  if v_def like '%order by%updated_at%' then
    raise exception 'POSTCHECK 0048 ÉCHEC : dépendance non portable updated_at détectée.';
  end if;

  raise notice 'POSTCHECK 0048 OK : trois RPC présentes, exécutables, portables.';
end $$;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
  from pg_proc p
 where p.pronamespace='public'::regnamespace
   and p.proname in ('admin_update_establishment','admin_set_permissions','admin_get_abonne_details')
 order by 1;

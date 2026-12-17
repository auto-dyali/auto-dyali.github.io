-- 0070_add_caissier_to_user_role.sql
-- Ajoute la valeur 'caissier' à l'enum public.user_role.
-- La fonction _intervention_actor_context (0064) référence déjà ce rôle.
-- Migration idempotente : ne fait rien si la valeur existe déjà.
-- À appliquer UNIQUEMENT après autorisation explicite sur Production.

begin;

do $$
begin
  if not exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'user_role' and e.enumlabel = 'caissier'
  ) then
    alter type public.user_role add value 'caissier';
  end if;
end $$;

commit;
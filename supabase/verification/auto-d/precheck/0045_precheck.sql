-- =====================================================================
-- AUTO DYALI — PRÉCHECK 0045 (LECTURE SEULE)
-- =====================================================================
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('public.profiles') is null then v_missing := array_append(v_missing, 'profiles'); end if;
  if to_regclass('public.employees') is null then v_missing := array_append(v_missing, 'employees'); end if;
  if to_regclass('public.audit_log') is null then v_missing := array_append(v_missing, 'audit_log'); end if;
  if to_regclass('public.establishments') is null then v_missing := array_append(v_missing, 'establishments'); end if;
  -- NB : subscriptions_audit n'est pas exigée — absente de Staging, elle est
  -- créée par 0046 (appliquée avant) et la boucle d'anonymisation de 0045 la
  -- saute proprement si elle est absente (garde table+colonne).
  if to_regclass('auth.users') is null then v_missing := array_append(v_missing, 'auth.users'); end if;

  if not exists (
    select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'is_saas_admin'
  ) then v_missing := array_append(v_missing, 'is_saas_admin'); end if;
  if not exists (
    select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'current_establishment_id'
  ) then v_missing := array_append(v_missing, 'current_establishment_id'); end if;
  if not exists (
    select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'admin_update_manager'
  ) then v_missing := array_append(v_missing, 'admin_update_manager'); end if;

  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'establishments' and column_name = 'archived_at'
  ) then v_missing := array_append(v_missing, 'establishments.archived_at'); end if;

  -- Colonnes d'anonymisation : INFORMATIF uniquement. La migration saute
  -- (table ou colonne absente) via sa garde table+colonne ; seule l'absence
  -- de `audit_log.actor_id` serait réellement bloquante.
  declare
    v_ref record;
    v_absents text := '';
  begin
    for v_ref in
      select * from (values
        ('subscriptions_audit', 'actor_id'),
        ('audit_log', 'actor_id'),
        ('stock_movements', 'actor_id'),
        ('inventory_counts', 'counted_by'),
        ('payments', 'received_by'),
        ('cash_sessions', 'opened_by'),
        ('cash_sessions', 'closed_by'),
        ('expenses', 'created_by'),
        ('onboarding_requests', 'manager_user_id'),
        ('support_tickets', 'requester_id'),
        ('ticket_messages', 'author_id'),
        ('crm_leads', 'owner_id'),
        ('invitations', 'created_by'),
        ('invitations', 'manager_user_id')
      ) as t(tbl, col)
    loop
      if not exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = v_ref.tbl and column_name = v_ref.col
      ) then
        v_absents := v_absents || v_ref.tbl || '.' || v_ref.col || ' ';
      end if;
    end loop;
    if v_absents <> '' then
      raise notice 'PRÉCHECK 0045 (info) : références optionnelles ignorées par la migration : %', v_absents;
    end if;
  end;

  if array_length(v_missing, 1) is not null then
    raise exception 'PRÉCHECK 0045 ÉCHEC : %', array_to_string(v_missing, ', ');
  end if;
  raise notice 'PRÉCHECK 0045 OK.';
end $$;

select column_name
  from information_schema.columns
 where table_schema = 'public' and table_name = 'profiles'
   and column_name in ('is_active','role','full_name','phone','establishment_id','login_id')
 order by column_name;

select column_name
  from information_schema.columns
 where table_schema = 'public' and table_name = 'employees'
   and column_name in ('profile_id','establishment_id','code','full_name','job_title','weekly_hours','active_permanent')
 order by column_name;

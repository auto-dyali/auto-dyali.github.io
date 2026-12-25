-- 0101 — Ajustement garde 0100 : autoriser contexte maintenance (service_role/postgres)
-- sans JWT utilisateur, tout en bloquant les employés/authenticated non-manager.
-- Ne modifie pas 0100 fichier historique ; remplace uniquement le trigger function.
begin;

create or replace function public._supplier_invoices_guard_contestation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_uid uuid;
  v_allow text;
begin
  if TG_OP <> 'UPDATE' then
    return NEW;
  end if;

  if NEW.status is distinct from OLD.status then
    v_uid := auth.uid();
    if v_uid is null then
      -- contexte maintenance/admin (sans JWT) : autorisé uniquement hors role API
      if current_user in ('authenticated', 'anon') then
        raise exception 'Authentification requise pour changer le statut facture.';
      end if;
      -- postgres/service_role : autorisé (maintenance contrôlée)
    else
      select p.role into v_role
        from public.profiles p
       where p.id = v_uid and p.is_active is true
       limit 1;
      if v_role not in ('manager','saas_admin') then
        raise exception 'Changement de statut facture réservé au Manager.';
      end if;
    end if;
  end if;

  -- Sortie de contestee : uniquement via RPC dédiée (GUC) ET pas un appel API direct.
  if OLD.status = 'contestee' and NEW.status is distinct from 'contestee' then
    v_allow := current_setting('app.resolve_contestation_invoice', true);
    if v_allow is distinct from OLD.id::text or current_user in ('authenticated', 'anon') then
      raise exception 'Résolution de contestation interdite hors RPC dédiée (utiliser resoudre_contestation_facture).';
    end if;
  end if;

  return NEW;
end;
$$;

commit;

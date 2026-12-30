-- =============================================================================
-- 20261229120000_permissions_ai_hardening.sql — PR #25 / mission GO Production
--
-- CORRECTION DE LA FAILLE DOCUMENTÉE (body PR #19, constatée en Staging ET
-- Production, antérieure à la PR) : la policy RLS `permissions_tenant_write`
-- permettait à TOUT manager d'INSERT/UPDATE/DELETE les permissions de son
-- établissement, y compris :
--   · s'auto-accorder permissions(role='manager', module='ai', can_view=true)
--     → contournement complet du gating du chatbot (chatbot_ai_autorise) ;
--   · créer des lignes role='saas_admin' (usurpation de privilèges) ;
--   · écrire des modules NON inclus dans le forfait (contournement plan_features),
--     sans aucun contrôle forfait ni audit serveur.
--
-- CONTRAT PRODUIT RÉEL (lues en base, jamais inventées) :
--   · RPC public.admin_set_permissions(p_establishment_id, p_role, p_permissions)
--     : réservée is_saas_admin(), rôle manager uniquement, CONTRÔLE FORFAIT par
--     plan_features(plan, module, enabled), audit obligatoire dans audit_log
--     ('set_permissions') — c'est la voie d'administration du droit IA.
--   · Module permissions (frontend, feature gold advanced_permissions) : le
--     manager édite les droits de son équipe pour 16 modules MÉTIER — le module
--     'ai' n'y figure PAS et le rôle saas_admin y est « non modifiable ici ».
--   · L'octroi/la révocation du droit IA est donc une opération SAAS_ADMIN, avec
--     contrôle forfait et audit — jamais un droit du manager.
--
-- CETTE MIGRATION :
--   1. restreint `permissions_tenant_write` : le manager conserve l'édition de
--      son équipe (modules métier) MAIS ne peut NI écrire le module 'ai' NI
--      écrire le rôle 'saas_admin' ; inter-établissement reste bloqué ;
--   2. ajoute un AUDIT SERVEUR obligatoire (trigger) sur toute écriture de
--      public.permissions → public.audit_log (actor auth.uid(), avant/après) —
--      complète l'audit frontend et garantit la traçabilité via API directe ;
--   3. ne touche AUCUNE ligne de données (aucune permission créée/supprimée) ;
--   4. est IDEMPOTENTE (drop if exists) et son ROLLBACK EXACT est fourni
--      (supabase/production/chatbot/hardening/ROLLBACK_permissions_hardening.sql
--      restaure la policy précédente à l'identique, définition capturée le
--      2026-12-29 depuis Staging et Production — identiques).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Policy d'écriture tenant CORRIGÉE
--    · saas_admin : écriture complète (voie d'administration, incl. module 'ai')
--    · manager    : écriture limitée à SON établissement, rôles ≠ saas_admin,
--      modules ≠ 'ai' (l'UI ne propose jamais 'ai' ni saas_admin)
--    · employee / caissier / client : AUCUNE écriture (is_manager() requis)
--    · inter-établissements : impossible (establishment_id = current)
-- ---------------------------------------------------------------------------
drop policy if exists permissions_tenant_write on public.permissions;

create policy permissions_tenant_write on public.permissions
  for all to authenticated
  using (
    public.is_saas_admin()
    or (
      public.is_manager()
      and establishment_id = public.current_establishment_id()
      and role <> 'saas_admin'::user_role
      and module <> 'ai'
    )
  )
  with check (
    public.is_saas_admin()
    or (
      public.is_manager()
      and establishment_id = public.current_establishment_id()
      and role <> 'saas_admin'::user_role
      and module <> 'ai'
    )
  );

comment on policy permissions_tenant_write on public.permissions is
  'Écriture des permissions : saas_admin complet (voie admin_set_permissions avec contrôle forfait et audit) ; manager limité à son établissement, rôles <> saas_admin et modules <> ai (le droit IA est réservé au Super Admin) ; employé/caissier/client jamais. Inter-établissements impossible.';

-- ---------------------------------------------------------------------------
-- 2. AUDIT SERVEUR OBLIGATOIRE — toute écriture de permissions est journalisée
--    dans public.audit_log (actor = auth.uid(), NULL pour service_role ;
--    payload avant/après complet). SECURITY DEFINER pour garantir l'écriture
--    quel que soit le rôle appelant (aucun échec silencieux d'audit).
-- ---------------------------------------------------------------------------
create or replace function public.permissions_audit_journaliser()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_etab uuid;
  v_action text;
  v_payload jsonb;
begin
  v_etab := coalesce(new.establishment_id, old.establishment_id);
  v_action := case tg_op
    when 'INSERT' then 'permissions.insert'
    when 'UPDATE' then 'permissions.update'
    else 'permissions.delete'
  end;
  if tg_op = 'DELETE' then
    v_payload := jsonb_build_object('before', to_jsonb(old));
  elsif tg_op = 'INSERT' then
    v_payload := jsonb_build_object('after', to_jsonb(new));
  else
    v_payload := jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new));
  end if;
  insert into public.audit_log
    (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values
    (v_etab, auth.uid(), v_action, 'permissions', coalesce(new.id, old.id), v_payload);
  return coalesce(new, old);
end $$;

drop trigger if exists permissions_audit_trigger on public.permissions;

create trigger permissions_audit_trigger
  after insert or update or delete on public.permissions
  for each row execute function public.permissions_audit_journaliser();

comment on function public.permissions_audit_journaliser() is
  'Audit serveur obligatoire : chaque INSERT/UPDATE/DELETE sur public.permissions est journalisé dans public.audit_log (actor auth.uid(), payload avant/après). Garantit la traçabilité des attributions/révocations même via API directe.';

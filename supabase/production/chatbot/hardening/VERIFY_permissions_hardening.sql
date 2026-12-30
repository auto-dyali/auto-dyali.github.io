-- =============================================================================
-- VERIFY_permissions_hardening.sql — postcheck du durcissement permissions
-- (migration 20261229120000_permissions_ai_hardening.sql)
--
-- LECTURE SEULE + tests RLS dans des transactions ROLLBACK (ZÉRO résidu :
-- aucune écriture persistée, audit annulé avec la transaction).
-- Exécutable en Production ET Staging après application de la migration.
--
-- Vérifie :
--   V1. policy permissions_tenant_write durcie (module <> 'ai' et
--       role <> 'saas_admin' pour le manager) ;
--   V2. trigger d'audit serveur présent ;
--   V3. manager actif : INSERT module='ai'  → REFUS (exception policy) ;
--   V4. manager actif : INSERT role='saas_admin' → REFUS ;
--   V5. anonymous : INSERT → REFUS ;
--   V6. (si un saas_admin actif existe) : INSERT module='ai' → AUTORISÉ
--       et audit_log journalise (delta=1 dans la transaction, annulée après).
-- =============================================================================

BEGIN READ ONLY;

\echo '=== V1. Policy durcie ==='
SELECT policyname,
       (qual LIKE '%module <> ''ai''%' OR qual LIKE '%module <> %ai%') AS manager_module_ai_bloque,
       (qual LIKE '%saas_admin''::user_role%') AS manager_role_saas_bloque,
       qual
FROM pg_policies
WHERE schemaname='public' AND tablename='permissions' AND policyname='permissions_tenant_write';

\echo '=== V2. Trigger audit serveur ==='
SELECT tgname, pg_get_triggerdef(oid) AS definition
FROM pg_trigger
WHERE tgrelid = 'public.permissions'::regclass AND tgname = 'permissions_audit_trigger';

ROLLBACK;

-- ---------------------------------------------------------------------------
-- Tests RLS (transactions annulées — zéro résidu)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_mgr uuid; v_etab uuid; v_saas uuid; v_av int; v_ap int;
BEGIN
  -- Choix d'un manager actif réel (premier trouvé).
  SELECT p.id, p.establishment_id INTO v_mgr, v_etab
    FROM public.profiles p
   WHERE p.role='manager' AND COALESCE(p.is_active,true)
     AND p.establishment_id IS NOT NULL
   ORDER BY p.id LIMIT 1;

  -- V3/V4 : tentatives manager (annulées immédiatement).
  IF v_mgr IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr)::text, true);
    PERFORM set_config('role', 'authenticated', true);

    BEGIN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr)::text, true);
      PERFORM set_config('role', 'authenticated', true);
      BEGIN
        INSERT INTO public.permissions (establishment_id, role, module, can_view)
        VALUES (v_etab, 'manager', 'ai', true);
        RAISE EXCEPTION 'V3 ECHEC : un manager a pu INSERER module=ai (policy non durcie ?)';
      EXCEPTION WHEN insufficient_privilege OR check_violation THEN
        RAISE NOTICE 'V3 OK : INSERT module=ai par manager REFUSÉ par la policy.';
      END;

      BEGIN
        INSERT INTO public.permissions (establishment_id, role, module, can_view)
        VALUES (v_etab, 'saas_admin', 'dashboard', true);
        RAISE EXCEPTION 'V4 ECHEC : un manager a pu INSERER role=saas_admin';
      EXCEPTION WHEN insufficient_privilege OR check_violation THEN
        RAISE NOTICE 'V4 OK : INSERT role=saas_admin par manager REFUSÉ.';
      END;
    END;
  ELSE
    RAISE NOTICE 'V3/V4 SKIPPED : aucun manager actif trouvé sur cette base.';
  END IF;

  -- V5 : anonymous.
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('role', 'anon', true);
  BEGIN
    INSERT INTO public.permissions (establishment_id, role, module, can_view)
    VALUES (v_etab, 'employee', 'pos', true);
    RAISE EXCEPTION 'V5 ECHEC : anon a pu INSERER une permission';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN
    RAISE NOTICE 'V5 OK : INSERT anonyme REFUSÉ.';
  END;
END $$;

-- ---------------------------------------------------------------------------
-- V6 : chemin autorisé (saas_admin) + audit — dans une transaction ANNULÉE.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_saas uuid; v_etab uuid; v_av int; v_ap int; v_row uuid;
BEGIN
  SELECT p.id INTO v_saas
    FROM public.profiles p
   WHERE p.role='saas_admin' AND COALESCE(p.is_active,true)
   ORDER BY p.id LIMIT 1;

  -- L'établissement CIBLE : celui du saas_admin s'il en a un, sinon un
  -- établissement actif quelconque (is_saas_admin() peut écrire sur TOUS).
  IF v_saas IS NULL THEN
    RAISE NOTICE 'V6 SKIPPED : aucun saas_admin actif sur cette base (évaluer manuellement).';
    RETURN;
  END IF;
  SELECT COALESCE(
           (SELECT p.establishment_id FROM public.profiles p WHERE p.id = v_saas AND p.establishment_id IS NOT NULL),
           (SELECT e.id FROM public.establishments e WHERE COALESCE(e.is_active,true) AND e.archived_at IS NULL ORDER BY e.id LIMIT 1)
         ) INTO v_etab;
  IF v_etab IS NULL THEN
    RAISE NOTICE 'V6 SKIPPED : aucun établissement disponible pour le test.';
    RETURN;
  END IF;

  -- Audit avant (hors transaction annulée : lecture seule).
  SELECT count(*) INTO v_av FROM public.audit_log WHERE action LIKE 'permissions.%';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_saas)::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    INSERT INTO public.permissions (establishment_id, role, module, can_view)
    VALUES (v_etab, 'manager', 'ai', true)
    RETURNING id INTO v_row;
    SELECT count(*) INTO v_ap FROM public.audit_log WHERE action LIKE 'permissions.%';
    IF v_ap - v_av < 1 THEN
      RAISE EXCEPTION 'V6 ECHEC : écriture saas_admin réussie MAIS audit absent (delta=%)', v_ap - v_av;
    END IF;
    RAISE NOTICE 'V6 OK : saas_admin peut accorder module=ai (audit journalisé, delta=% — transaction ANNULÉE, zéro résidu)', v_ap - v_av;
    RAISE EXCEPTION 'fin_v6_rollback';   -- provoque le ROLLBACK (aucun résidu)
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'fin_v6_rollback' THEN
      IF SQLERRM LIKE 'V6 ECHEC%' THEN RAISE; END IF;
      RAISE EXCEPTION 'V6 ECHEC : saas_admin n''a pas pu accorder module=ai (%).', SQLERRM;
    END IF;
    -- rollback volontaire : rien n'est persisté
  END;
END $$;

\echo '=== VERIFY TERMINÉ (aucun résidu : toutes les écritures annulées) ==='

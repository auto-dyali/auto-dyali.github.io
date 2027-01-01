-- TEST ISOLATION A/B — RESET COMPTE PRO
-- ATTENTION: exécuter UNIQUEMENT sur base de test isolée ou établissements JETABLES explicitement autorisés.
-- INTERDIT sur établissements réels/clients.
--
-- Usage (psql):
--   \set expected_ref 'local-or-staging-ref'
--   \set establishment_a_id '...'
--   \set establishment_b_id '...'
--   \set establishment_a_name '...nom exact...'
--   \set confirm_name '...nom exact A...'
--   \set mode 'ventes'   -- ventes|stocks|documents|cheques|complet
--   \set allow_real_run 'NO'
-- \i scripts/reset-compte-pro/test-tenant-isolation.sql
--
-- Par défaut ce script ROLLBACK. Pour valider réellement (base test jetable uniquement),
-- mettre allow_real_run à YES et COMMIT_MANUALLY à YES, puis remplacer ROLLBACK final.

\if :{?expected_ref}
\else
\set expected_ref ''
\endif
\if :{?establishment_a_id}
\else
\set establishment_a_id ''
\endif
\if :{?establishment_b_id}
\else
\set establishment_b_id ''
\endif
\if :{?establishment_a_name}
\else
\set establishment_a_name ''
\endif
\if :{?confirm_name}
\else
\set confirm_name ''
\endif
\if :{?mode}
\else
\set mode 'ventes'
\endif
\if :{?allow_real_run}
\else
\set allow_real_run 'NO'
\endif

BEGIN;

DO $$
BEGIN
  IF current_database() = 'postgres' AND current_user LIKE 'postgres.%' THEN
    -- connexion pooler possible; la preuve ref est portée par expected_ref/runner externe
    NULL;
  END IF;
END $$;

DO $$
DECLARE
  v_a uuid := NULLIF(:'establishment_a_id','')::uuid;
  v_b uuid := NULLIF(:'establishment_b_id','')::uuid;
  v_a_name text := NULLIF(:'establishment_a_name','');
  v_mode text := :'mode';
  v_allow text := upper(:'allow_real_run');
BEGIN
  IF v_a IS NULL OR v_b IS NULL THEN
    RAISE EXCEPTION 'NO-GO: establishment_a_id / establishment_b_id requis';
  END IF;
  IF v_a = v_b THEN
    RAISE EXCEPTION 'NO-GO: A et B doivent être différents';
  END IF;
  IF v_a_name IS NULL OR btrim(v_a_name) = '' THEN
    RAISE EXCEPTION 'NO-GO: establishment_a_name requis';
  END IF;
  IF v_mode NOT IN ('ventes','stocks','documents','cheques','complet') THEN
    RAISE EXCEPTION 'NO-GO: mode invalide %', v_mode;
  END IF;
  IF v_allow <> 'YES' THEN
    RAISE NOTICE 'MODE SÉCURITÉ: allow_real_run=NO => le script effectuera un ROLLBACK final.';
  END IF;
END $$;

-- Snapshot avant
CREATE TEMP TABLE _snap_before AS
SELECT
  e.id AS establishment_id,
  e.name,
  (SELECT count(*) FROM public.profiles p WHERE p.establishment_id = e.id) AS profiles_count,
  (SELECT count(*) FROM public.establishment_users eu WHERE eu.establishment_id = e.id) AS establishment_users_count,
  (SELECT count(*) FROM public.subscriptions s WHERE s.establishment_id = e.id) AS subscriptions_count,
  (SELECT count(*) FROM public.products p WHERE p.establishment_id = e.id) AS products_count,
  (SELECT coalesce(sum(p.stock),0) FROM public.products p WHERE p.establishment_id = e.id) AS products_stock_sum,
  (SELECT count(*) FROM public.clients c WHERE c.establishment_id = e.id) AS clients_count,
  (SELECT count(*) FROM public.suppliers s WHERE s.establishment_id = e.id) AS suppliers_count,
  (SELECT count(*) FROM public.sales s WHERE s.establishment_id = e.id) AS sales_count,
  (SELECT count(*) FROM public.sale_items si WHERE si.establishment_id = e.id) AS sale_items_count,
  (SELECT count(*) FROM public.payments p WHERE p.establishment_id = e.id) AS payments_count,
  (SELECT count(*) FROM public.cheques c WHERE c.establishment_id = e.id) AS cheques_count,
  (SELECT count(*) FROM public.stock_movements sm WHERE sm.establishment_id = e.id) AS stock_movements_count,
  (SELECT count(*) FROM public.commercial_documents_archive a WHERE a.establishment_id = e.id) AS archives_count
FROM public.establishments e
WHERE e.id IN (NULLIF(:'establishment_a_id','')::uuid, NULLIF(:'establishment_b_id','')::uuid);

SELECT * FROM _snap_before ORDER BY name;

-- Exécution contrôlée: appel RPC reset sur A uniquement.
-- Nécessite un contexte SQL autorisant l'appel réel; sinon ce script sert de gabarit et doit être exécuté via procédure autorisée.
DO $$
DECLARE
  v_a uuid := NULLIF(:'establishment_a_id','')::uuid;
  v_name text := NULLIF(:'confirm_name','');
  v_mode text := :'mode';
  v_allow text := upper(:'allow_real_run');
  v_preview jsonb;
  v_result jsonb;
BEGIN
  IF v_allow <> 'YES' THEN
    RAISE NOTICE 'SKIP EXECUTION: allow_real_run=NO (gabarit/préparation).';
    RETURN;
  END IF;

  v_preview := public.admin_reset_establishment_preview(v_a, v_mode);
  RAISE NOTICE 'PREVIEW A=%', v_preview;

  v_result := public.admin_reset_establishment(
    p_establishment_id := v_a,
    p_mode := v_mode,
    p_confirm_name := v_name,
    p_final_confirm := true
  );
  RAISE NOTICE 'RESULT A=%', v_result;
END $$;

-- Snapshot après
CREATE TEMP TABLE _snap_after AS
SELECT
  e.id AS establishment_id,
  e.name,
  (SELECT count(*) FROM public.profiles p WHERE p.establishment_id = e.id) AS profiles_count,
  (SELECT count(*) FROM public.establishment_users eu WHERE eu.establishment_id = e.id) AS establishment_users_count,
  (SELECT count(*) FROM public.subscriptions s WHERE s.establishment_id = e.id) AS subscriptions_count,
  (SELECT count(*) FROM public.products p WHERE p.establishment_id = e.id) AS products_count,
  (SELECT coalesce(sum(p.stock),0) FROM public.products p WHERE p.establishment_id = e.id) AS products_stock_sum,
  (SELECT count(*) FROM public.clients c WHERE c.establishment_id = e.id) AS clients_count,
  (SELECT count(*) FROM public.suppliers s WHERE s.establishment_id = e.id) AS suppliers_count,
  (SELECT count(*) FROM public.sales s WHERE s.establishment_id = e.id) AS sales_count,
  (SELECT count(*) FROM public.sale_items si WHERE si.establishment_id = e.id) AS sale_items_count,
  (SELECT count(*) FROM public.payments p WHERE p.establishment_id = e.id) AS payments_count,
  (SELECT count(*) FROM public.cheques c WHERE c.establishment_id = e.id) AS cheques_count,
  (SELECT count(*) FROM public.stock_movements sm WHERE sm.establishment_id = e.id) AS stock_movements_count,
  (SELECT count(*) FROM public.commercial_documents_archive a WHERE a.establishment_id = e.id) AS archives_count
FROM public.establishments e
WHERE e.id IN (NULLIF(:'establishment_a_id','')::uuid, NULLIF(:'establishment_b_id','')::uuid);

SELECT * FROM _snap_after ORDER BY name;

-- Comparaison B (doit être identique)
SELECT
  b.name,
  b.establishment_id,
  (to_jsonb(b) - 'name' - 'establishment_id') = (to_jsonb(a) - 'name' - 'establishment_id') AS b_unchanged,
  to_jsonb(b) - 'name' - 'establishment_id' AS before_values,
  to_jsonb(a) - 'name' - 'establishment_id' AS after_values
FROM _snap_before b
JOIN _snap_after a USING (establishment_id)
WHERE b.establishment_id = NULLIF(:'establishment_b_id','')::uuid;

-- Garde-fou: échec si B a changé
DO $$
DECLARE
  v_b uuid := NULLIF(:'establishment_b_id','')::uuid;
  v_same boolean;
BEGIN
  SELECT (to_jsonb(b) - 'name' - 'establishment_id') = (to_jsonb(a) - 'name' - 'establishment_id')
  INTO v_same
  FROM _snap_before b JOIN _snap_after a USING (establishment_id)
  WHERE b.establishment_id = v_b;

  IF v_same IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'NO-GO ISOLATION: établissement B modifié';
  END IF;
  RAISE NOTICE 'OK isolation: B inchangé';
END $$;

-- Rapport A (delta)
SELECT
  b.name,
  b.establishment_id,
  (to_jsonb(a) - 'name' - 'establishment_id') AS after_values,
  (to_jsonb(b) - 'name' - 'establishment_id') AS before_values
FROM _snap_before b
JOIN _snap_after a USING (establishment_id)
WHERE b.establishment_id = NULLIF(:'establishment_a_id','')::uuid;

-- Par défaut ROLLBACK (sécurité)
ROLLBACK;

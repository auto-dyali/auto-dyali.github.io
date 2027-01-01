-- AUTO DYALI — Contrôle d'intégrité archive factures (read-only)
-- Cible: Staging yocufscgninxiihwiepa uniquement.
-- Usage: psql ... -v ON_ERROR_STOP=1 -f scripts/reset-compte-pro/archive-integrity-check.sql

\set ON_ERROR_STOP on

-- Garde: l'opérateur doit confirmer la ref staging explicitement.
-- NOTE: expected_ref est une garde opérateur (defense-in-depth) mais NE PROUVE PAS
-- à elle seule l'identité du serveur. Utiliser le lanceur sécurisé:
--   node scripts/reset-compte-pro/run-staging-sql.mjs --ref yocufscgninxiihwiepa --file scripts/reset-compte-pro/archive-integrity-check.sql
-- Le lanceur refuse host/user/ref non-staging et refuse la ref Production.
-- Exemple: psql ... -v expected_ref=yocufscgninxiihwiepa -f ...
\if :{?expected_ref}
\else
\set expected_ref ''
\endif
SELECT (:'expected_ref' = 'yocufscgninxiihwiepa') AS ok_ref \gset
\if :ok_ref
\echo OK ref staging confirmée
\else
\echo REFUS: expected_ref doit être yocufscgninxiihwiepa
\set ON_ERROR_STOP on
DO $$ BEGIN RAISE EXCEPTION 'REFUS: expected_ref staging requis.'; END $$;
\endif

DO $$
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'REFUS: db inattendue (%).', current_database();
  END IF;
END $$;

-- 1) Structure table
SELECT 'COLUMNS' AS check_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name='commercial_documents_archive'
ORDER BY ordinal_position;

-- 2) Contraintes
SELECT 'CONSTRAINTS' AS check_name, conname, pg_get_constraintdef(c.oid) AS def
FROM pg_constraint c
JOIN pg_class t ON t.oid=c.conrelid
JOIN pg_namespace n ON n.oid=t.relnamespace
WHERE n.nspname='public' AND t.relname='commercial_documents_archive'
ORDER BY conname;

-- 3) RLS / policies
SELECT 'RLS' AS check_name, relname, relrowsecurity, relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='commercial_documents_archive';

SELECT 'POLICIES' AS check_name, policyname, cmd, roles, qual, with_check
FROM pg_policies WHERE schemaname='public' AND tablename='commercial_documents_archive';

-- 4) Grants
SELECT 'GRANTS' AS check_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='commercial_documents_archive'
ORDER BY 1,2;

-- 5) Fonctions reset (SECURITY DEFINER / search_path)
SELECT 'FUNCTIONS' AS check_name, p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS security_definer, p.proconfig AS config
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('admin_reset_establishment_preview','admin_reset_establishment','_admin_reset_compte_pro_plan')
ORDER BY p.proname;

-- 6) Intégrité données archive (pas d'orphelins, payload présent)
SELECT 'INTEGRITY' AS check_name,
  count(*) AS total,
  count(*) FILTER (WHERE payload IS NULL) AS payload_null,
  count(*) FILTER (WHERE establishment_id IS NULL) AS estab_null,
  count(*) FILTER (WHERE doc_type NOT IN ('invoice','supplier_invoice')) AS bad_type,
  count(*) FILTER (WHERE doc_id IS NULL) AS doc_id_null
FROM public.commercial_documents_archive;

-- 7) Orphelins établissement
SELECT 'ORPHANS' AS check_name, count(*) AS orphan_rows
FROM public.commercial_documents_archive a
LEFT JOIN public.establishments e ON e.id = a.establishment_id
WHERE e.id IS NULL;

-- 8) Doublons (doit être 0 grâce à unique)
SELECT 'DUPLICATES' AS check_name, doc_type, doc_id, count(*)
FROM public.commercial_documents_archive
GROUP BY doc_type, doc_id HAVING count(*) > 1;

-- 9) Traçabilité minimale
SELECT 'TRACEABILITY_SAMPLE' AS check_name, establishment_id, doc_type, doc_id, reset_mode, archived_at, archived_by
FROM public.commercial_documents_archive
ORDER BY archived_at DESC LIMIT 20;

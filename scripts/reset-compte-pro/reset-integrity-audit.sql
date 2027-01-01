-- Audit lecture seule — reset compte pro (isolation tenant / intégrité).
-- A exécuter uniquement via runner sécurisé (staging) ou sur base de test locale.
-- Aucune modification de données.

BEGIN TRANSACTION READ ONLY;

DO $$
BEGIN
  IF current_setting('transaction_read_only') <> 'on' THEN
    RAISE EXCEPTION 'SECURITY: READ ONLY required';
  END IF;
END $$;

SELECT
  current_database() AS database_name,
  current_user AS database_user,
  current_setting('transaction_read_only') AS read_only,
  now() AS audited_at;

-- 1) Fonctions attendues
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  p.prosecdef AS security_definer,
  pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.proname IN (
  'admin_reset_establishment_preview',
  'admin_reset_establishment',
  '_admin_reset_compte_pro_plan',
  'is_saas_admin'
)
ORDER BY p.proname, arguments;

-- 2) Politiques RLS tables archive/reset
SELECT
  schemaname,
  tablename,
  policyname,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE tablename ILIKE '%archive%'
   OR tablename IN ('establishments','profiles','establishment_users')
ORDER BY schemaname, tablename, policyname;

-- 3) RLS activée sur archive
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('commercial_documents_archive')
ORDER BY c.relname;

-- 4) Grants archive (aucun droit d'écriture attendu pour authenticated/anon)
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='commercial_documents_archive'
ORDER BY grantee, privilege_type;

-- 5) Contraintes FK des tables opérationnelles ciblées par reset
SELECT
  conrelid::regclass AS source_table,
  confrelid::regclass AS referenced_table,
  conname AS constraint_name,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype = 'f'
  AND conrelid::regclass::text IN (
    'public.sales','public.sale_items','public.payments','public.invoices','public.interventions',
    'public.stock_movements','public.inventory_counts','public.product_lots','public.products',
    'public.cheques','public.cheque_events','public.cheque_notifications','public.cheque_messages','public.cheque_allocations',
    'public.quotes','public.bons_livraison','public.bons_commande','public.supplier_invoices','public.avoirs',
    'public.supplier_credits','public.supplier_orders','public.supplier_order_items','public.supplier_documents',
    'public.supplier_purchase_requests','public.supplier_purchase_request_events','public.supplier_audit_events',
    'public.financial_periods','public.customer_credits','public.customer_debts','public.supplier_debts',
    'public.livre_caisse','public.work_orders','public.service_orders','public.workshop_mechanics',
    'public.appointments','public.establishment_notification_log','public.audit_log','public.files'
  )
ORDER BY 1::text, 3;

-- 6) Colonnes establishment_id présentes (preuves d'isolation par table)
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public'
  AND column_name='establishment_id'
  AND table_name IN (
    'sales','sale_items','payments','invoices','interventions','stock_movements','inventory_counts','product_lots','products',
    'cheques','cheque_events','cheque_notifications','cheque_messages','cheque_allocations',
    'quotes','bons_livraison','bons_commande','supplier_invoices','avoirs','supplier_credits','supplier_orders','supplier_order_items',
    'supplier_documents','supplier_purchase_requests','supplier_purchase_request_events','supplier_audit_events',
    'financial_periods','customer_credits','customer_debts','supplier_debts','livre_caisse','work_orders','service_orders',
    'workshop_mechanics','appointments','establishment_notification_log','audit_log','files','establishment_storage_files','commercial_documents_archive'
  )
ORDER BY table_name;

-- 7) Tables cibles manquant establishment_id (doit être vide)
SELECT t.table_name
FROM (VALUES
  ('sales'),('sale_items'),('payments'),('invoices'),('interventions'),('stock_movements'),('inventory_counts'),('product_lots'),('products'),
  ('cheques'),('cheque_events'),('cheque_notifications'),('cheque_messages'),('cheque_allocations'),
  ('quotes'),('bons_livraison'),('bons_commande'),('supplier_invoices'),('avoirs'),('supplier_credits'),('supplier_orders'),('supplier_order_items'),
  ('supplier_documents'),('supplier_purchase_requests'),('supplier_purchase_request_events'),('supplier_audit_events'),
  ('financial_periods'),('customer_credits'),('customer_debts'),('supplier_debts'),('livre_caisse'),('work_orders'),('service_orders'),
  ('workshop_mechanics'),('appointments'),('establishment_notification_log'),('audit_log'),('files'),('establishment_storage_files'),('commercial_documents_archive')
) AS t(table_name)
JOIN information_schema.tables it ON it.table_schema='public' AND it.table_name=t.table_name
LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=t.table_name AND c.column_name='establishment_id'
WHERE c.column_name IS NULL
ORDER BY t.table_name;

-- 8) Audit reset: doublons d'action (même établissement, même mode, < 2s) — signal d'investigation
SELECT
  a1.id AS audit_id_1,
  a2.id AS audit_id_2,
  a1.establishment_id,
  (a1.payload_json->>'mode') AS mode,
  a1.created_at,
  a2.created_at
FROM public.audit_log a1
JOIN public.audit_log a2
  ON a1.id < a2.id
 AND a1.establishment_id = a2.establishment_id
 AND a1.action = 'admin_reset_compte_pro'
 AND a2.action = 'admin_reset_compte_pro'
 AND coalesce(a1.payload_json->>'mode','') = coalesce(a2.payload_json->>'mode','')
 AND abs(extract(epoch from (a1.created_at - a2.created_at))) < 2
ORDER BY a1.created_at DESC
LIMIT 100;

-- 9) Archive: orphelins / incohérences
SELECT 'archive_orphan_establishment' AS check_name, count(*)::bigint AS value
FROM public.commercial_documents_archive a
LEFT JOIN public.establishments e ON e.id = a.establishment_id
WHERE e.id IS NULL;

SELECT 'archive_missing_payload' AS check_name, count(*)::bigint AS value
FROM public.commercial_documents_archive WHERE payload IS NULL;

SELECT 'archive_missing_establishment_id' AS check_name, count(*)::bigint AS value
FROM public.commercial_documents_archive WHERE establishment_id IS NULL;

-- 10) Cohérence archive vs source (orphelin doc_id selon type, quand table source existe)
SELECT * FROM (
  SELECT 'invoice_orphan'::text AS check_name, count(*)::bigint AS value
  FROM public.commercial_documents_archive a
  WHERE a.doc_type='invoice'
    AND to_regclass('public.invoices') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = a.doc_id AND i.establishment_id = a.establishment_id)
  UNION ALL
  SELECT 'supplier_invoice_orphan', count(*)::bigint
  FROM public.commercial_documents_archive a
  WHERE a.doc_type='supplier_invoice'
    AND to_regclass('public.supplier_invoices') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.supplier_invoices i WHERE i.id = a.doc_id AND i.establishment_id = a.establishment_id)
) s
ORDER BY check_name;

-- 11) Registre storage (si présent) — signal uniquement
DO $$
DECLARE v_count bigint;
BEGIN
  IF to_regclass('public.establishment_storage_files') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.establishment_storage_files f LEFT JOIN public.establishments e ON e.id=f.establishment_id WHERE e.id IS NULL'
      INTO v_count;
    RAISE NOTICE 'storage_registry_orphan_establishment=%', v_count;
  ELSE
    RAISE NOTICE 'storage_registry_orphan_establishment=SKIPPED (table absente)';
  END IF;

  IF to_regclass('public.files') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.files f LEFT JOIN public.establishments e ON e.id=f.establishment_id WHERE e.id IS NULL'
      INTO v_count;
    RAISE NOTICE 'files_orphan_establishment=%', v_count;
  ELSE
    RAISE NOTICE 'files_orphan_establishment=SKIPPED (table absente)';
  END IF;
END $$;

ROLLBACK;

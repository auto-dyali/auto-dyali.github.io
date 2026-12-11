-- =====================================================================
-- AUTO DYALI — Contrat de données du parcours de retour POS
-- Objet : vérifier en LECTURE SEULE que la base cible respecte les
--         prérequis du parcours de retour (moteur pur + service POS).
--
-- SÉCURITÉ : le script est encadré par « BEGIN READ ONLY » : PostgreSQL
-- refuse toute écriture dans cette transaction (vérifié : « cannot
-- execute UPDATE in a read-only transaction »). Aucune migration, aucun
-- INSERT/UPDATE/DELETE ne peut donc aboutir, même par erreur.
--
-- Usage :
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/pos-contract-readonly.sql
--
-- Attendu : 0 erreur ; les sections marquées ANOMALIE listent les écarts
-- connus, à traiter avant d'autoriser la phase d'écriture.
-- =====================================================================

\set ON_ERROR_STOP on
BEGIN READ ONLY;

\echo '### C1. FONCTIONS POS DISPONIBLES'
SELECT p.proname
    || ' | existe=OUI'
    || ' | security=' || CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END
    || ' | anon=' || has_function_privilege('anon', p.oid, 'EXECUTE')::text
    || ' | authenticated=' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('create_pos_sale','create_pos_sale_v2','get_my_profile','is_manager','current_establishment_id')
ORDER BY 1;

\echo '### C2. FONCTION D INCREMENT / REMBOURSEMENT (ANOMALIE ATTENDUE : absente)'
SELECT coalesce(string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ', '), 'AUCUNE')
    AS fonctions_stock
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND (p.proname ILIKE '%refund%' OR p.proname ILIKE '%retour%'
       OR (p.proname ILIKE '%stock%' AND p.proname NOT ILIKE '%decrement%'));

\echo '### C3. TYPE DE products.stock (ANOMALIE si integer : dérive sur quantités fractionnaires)'
SELECT table_name || '.' || column_name || ' | ' || data_type || ' | nullable=' || is_nullable
FROM information_schema.columns
WHERE table_schema='public' AND table_name='products' AND column_name='stock';

\echo '### C4. CONTRAINTES NOT NULL EXIGEES PAR LE SERVICE DE RETOUR'
SELECT table_name || '.' || column_name || ' | nullable=' || is_nullable
FROM information_schema.columns
WHERE table_schema='public'
  AND (table_name, column_name) IN (
    ('sales','establishment_id'),('sales','paid_total'),('sales','status'),
    ('sale_items','quantity'),('sale_items','product_id'),
    ('payments','establishment_id'),('payments','sale_id'),('payments','amount'),
    ('stock_movements','establishment_id'),('stock_movements','quantity'))
ORDER BY 1;

\echo '### C5. ENUM sales.status (doit contenir open/paid/partial/refunded/cancelled)'
SELECT e.enumlabel AS statut FROM pg_enum e
JOIN pg_type t ON t.oid = e.enumtypid
WHERE t.typname='sale_status' ORDER BY e.enumsortorder;

\echo '### C6. POLICIES RLS SUR LES TABLES DU RETOUR (contrôle de rôle ?)'
SELECT tablename || ' | ' || policyname || ' | cmd=' || cmd || ' | with_check=' || coalesce(with_check,'-')
FROM pg_policies
WHERE schemaname='public'
  AND tablename IN ('audit_log','sales','payments','stock_movements','products')
ORDER BY tablename, policyname;

\echo '### C7. ROLES AYANT LE DROIT DE MODIFIER (permissions module=pos)'
SELECT establishment_id::text || ' | role=' || role::text || ' | module=' || module || ' | can_edit=' || can_edit::text
FROM public.permissions WHERE module='pos' ORDER BY establishment_id, role;

\echo '### C8. COMPTES DISPONIBLES POUR UN TEST (rôle + rotation du mot de passe)'
SELECT role::text || ' | must_change_password=' || coalesce(must_change_password::text,'n/a')
    || ' | etab=' || coalesce(establishment_id::text,'-')
FROM public.profiles ORDER BY role;

\echo '### C9. COMPTEURS DE RÉFÉRENCE (snapshot avant test d intégration)'
SELECT 'sales=' || (SELECT count(*) FROM public.sales)
    || ' | sale_items=' || (SELECT count(*) FROM public.sale_items)
    || ' | payments=' || (SELECT count(*) FROM public.payments)
    || ' | stock_movements=' || (SELECT count(*) FROM public.stock_movements)
    || ' | audit_log=' || (SELECT count(*) FROM public.audit_log)
    || ' | produits=' || (SELECT count(*) FROM public.products) AS compteurs;

\echo '### C10. RETOURS DÉJÀ EXÉCUTÉS (historique)'
SELECT (SELECT count(*) FROM public.audit_log WHERE action='pos_sale_refund')::text
    || ' entrées audit pos_sale_refund | '
    || (SELECT count(*) FROM public.payments WHERE amount < 0)::text
    || ' paiements négatifs' AS historique_retours;

\echo '### C11. VENTES PAR STATUT (volume, aucun PII)'
SELECT status || ' | ' || count(*)::text FROM public.sales GROUP BY status ORDER BY status;

\echo '### C12. INTÉGRITÉ DU STOCK (produits sans stock mais mouvements « out »)'
SELECT count(*)::text || ' produits avec stock < 0' FROM public.products WHERE stock < 0;

COMMIT;

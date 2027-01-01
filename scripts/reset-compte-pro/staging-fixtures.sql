-- AUTO DYALI — Fixtures Staging pour validation "Réinitialiser le compte"
-- Cible UNIQUEMENT : Supabase Staging yocufscgninxiihwiepa (refus sinon).
--
-- USAGE (psql) :
--   \set establishment_a_id '...uuid...'
--   \set establishment_a_name 'ZZ_RESET_E2E_A'
--   \set establishment_b_id '...uuid...'
--   \set establishment_b_name 'ZZ_RESET_E2E_B'
--   \i scripts/reset-compte-pro/staging-fixtures.sql
--
-- SÉCURITÉ :
-- - Refuse si current_database()/projet n'est pas le staging attendu (vérification via nom DB/projet côté opérateur + garde manuelle obligatoire).
-- - Refuse si A/B ne sont pas des établissements explicitement jetables (nom préfixé ZZ_RESET_ / ZZ_ / TEST / E2E).
-- - Données SYNTHÉTIQUES uniquement.
-- - Toute la validation est encapsulée dans une transaction terminée par ROLLBACK.
-- - Ne jamais exécuter sur Production.

\set ON_ERROR_STOP on

BEGIN;

-- Les blocs DO (dollar-quoted) ne subissent pas l'interpolation psql :'var'.
-- On expose donc les variables via des GUC TRANSACTIONNELS (locale au BEGIN;
-- annulée par le ROLLBACK final — aucune persistance).

SELECT set_config('reset_est.a_id', :'establishment_a_id', true) AS _guc_a;
SELECT set_config('reset_est.a_name', :'establishment_a_name', true) AS _guc_an;
SELECT set_config('reset_est.b_id', :'establishment_b_id', true) AS _guc_b;
SELECT set_config('reset_est.b_name', :'establishment_b_name', true) AS _guc_bn;

-- Garde 1: environnement (confirmation explicite ref staging)
-- NOTE: expected_ref est une garde opérateur (defense-in-depth) mais NE PROUVE PAS
-- à elle seule l'identité du serveur. Utiliser le lanceur sécurisé:
--   node scripts/reset-compte-pro/run-staging-sql.mjs --ref yocufscgninxiihwiepa --file scripts/reset-compte-pro/staging-fixtures.sql ...
-- Le lanceur refuse host/user/ref non-staging et refuse la ref Production.
\if :{?expected_ref}
\else
\set expected_ref ''
\endif
SELECT (:'expected_ref' = 'yocufscgninxiihwiepa') AS ok_ref \gset
\if :ok_ref
\echo OK ref staging confirmée
\else
DO $$ BEGIN RAISE EXCEPTION 'REFUS: expected_ref doit être yocufscgninxiihwiepa. Staging uniquement.'; END $$;
\endif

DO $$
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'REFUS: db inattendue (%).', current_database();
  END IF;
END $$;

-- Garde 2: paramètres
DO $$
BEGIN
  IF NULLIF(current_setting('reset_est.a_id', true), '') IS NULL
     OR NULLIF(current_setting('reset_est.b_id', true), '') IS NULL THEN
    RAISE EXCEPTION 'REFUS: establishment_a_id / establishment_b_id requis.';
  END IF;
  IF NULLIF(current_setting('reset_est.a_name', true), '') IS NULL
     OR NULLIF(current_setting('reset_est.b_name', true), '') IS NULL THEN
    RAISE EXCEPTION 'REFUS: establishment_a_name / establishment_b_name requis.';
  END IF;
END $$;

-- Garde 3: établissements jetables uniquement
DO $$
DECLARE
  a_name text; b_name text; a_ok boolean; b_ok boolean;
BEGIN
  SELECT name INTO a_name FROM public.establishments WHERE id = current_setting('reset_est.a_id', true)::uuid;
  SELECT name INTO b_name FROM public.establishments WHERE id = current_setting('reset_est.b_id', true)::uuid;
  IF a_name IS NULL OR b_name IS NULL THEN
    RAISE EXCEPTION 'REFUS: établissement A ou B introuvable.';
  END IF;
  IF a_name <> current_setting('reset_est.a_name', true) OR b_name <> current_setting('reset_est.b_name', true) THEN
    RAISE EXCEPTION 'REFUS: nom A/B ne correspond pas (A=%, B=%).', a_name, b_name;
  END IF;
  a_ok := (a_name ~* '(^ZZ_RESET_|^ZZ_|TEST|E2E|JETABLE)');
  b_ok := (b_name ~* '(^ZZ_RESET_|^ZZ_|TEST|E2E|JETABLE)');
  IF NOT a_ok OR NOT b_ok THEN
    RAISE EXCEPTION 'REFUS: A/B doivent être des établissements JETABLES (nom test). A=%, B=%', a_name, b_name;
  END IF;
END $$;

-- Contexte Super Admin (pour appels RPC). Remplacer par un id Super Admin réel autorisé si besoin.
-- Par défaut on utilise le profil saas_admin connu en staging (lecture seule de rôle).
DO $$
DECLARE v_sa uuid;
BEGIN
  SELECT id INTO v_sa FROM public.profiles WHERE role = 'saas_admin' ORDER BY created_at ASC LIMIT 1;
  IF v_sa IS NULL THEN
    RAISE EXCEPTION 'REFUS: aucun Super Admin trouvé.';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_sa::text, true);
END $$;

-- Nettoyage préalable des fixtures synthétiques (idempotent, limité aux 2 établissements jetables)
DELETE FROM public.sale_items WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND label LIKE 'ZZ_FIXTURE_%';
DELETE FROM public.payments WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND sale_id IN (('11' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, ('22' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid);
DELETE FROM public.invoices WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND number LIKE 'ZZ-FIX-%';
DELETE FROM public.sales WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND reference LIKE 'ZZ_FIXTURE_%';
DELETE FROM public.stock_movements WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND reference LIKE 'ZZ_FIXTURE_%';
DELETE FROM public.cheque_events WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND cheque_id IN (('61' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, ('62' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid);
DELETE FROM public.cheques WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND id IN (('61' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, ('62' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid);
DELETE FROM public.establishment_storage_files WHERE establishment_id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) AND object_path LIKE '%ZZ_FIXTURE_%';

-- Fixtures synthétiques A/B (colonnes minimales observées sur le schéma staging)
INSERT INTO public.clients (id, establishment_id, code, full_name, balance_due)
VALUES
  (('aa' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, 'ZZ-FIX-A', 'ZZ_FIXTURE Client A', 0),
  (('bb' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, 'ZZ-FIX-B', 'ZZ_FIXTURE Client B', 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.products (id, establishment_id, name, sku, sale_price, stock, category)
VALUES
  (('cc' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, 'ZZ_FIXTURE Produit A', 'ZZ-FIX-A', 100, 10, 'piece'),
  (('dd' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, 'ZZ_FIXTURE Produit B', 'ZZ-FIX-B', 100, 10, 'piece')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sales (id, establishment_id, reference, status, total)
VALUES
  (('11' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, 'ZZ_FIXTURE_SALE_A', 'paid', 100),
  (('22' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, 'ZZ_FIXTURE_SALE_B', 'paid', 100)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sale_items (id, establishment_id, sale_id, label, quantity, unit_price)
VALUES
  (('31' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, ('11' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, 'ZZ_FIXTURE_ITEM_A', 1, 100),
  (('32' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, ('22' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, 'ZZ_FIXTURE_ITEM_B', 1, 100)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.payments (id, establishment_id, sale_id, method, amount)
VALUES
  (('41' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, ('11' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, 'cash', 100),
  (('42' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, ('22' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, 'cash', 100)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.stock_movements (id, establishment_id, product_id, quantity, direction, reference)
VALUES
  (('51' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, ('cc' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, 1, 'in', 'ZZ_FIXTURE_STOCK_A'),
  (('52' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, ('dd' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, 1, 'in', 'ZZ_FIXTURE_STOCK_B')
ON CONFLICT (id) DO NOTHING;

-- cheques: schéma staging observé (pas de colonne reference) — insert minimal
INSERT INTO public.cheques (id, establishment_id, amount, status)
VALUES
  (('61' || substr(replace(:'establishment_a_id','-',''),1,30))::uuid, (:'establishment_a_id')::uuid, 100, 'encaisse'),
  (('62' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid, (:'establishment_b_id')::uuid, 100, 'encaisse')
ON CONFLICT (id) DO NOTHING;

-- Témoin avant
SELECT 'BEFORE' AS phase, e.name,
  (select count(*) from public.sales s where s.establishment_id=e.id) sales,
  (select count(*) from public.stock_movements sm where sm.establishment_id=e.id) stock_moves,
  (select count(*) from public.cheques c where c.establishment_id=e.id) cheques
FROM public.establishments e WHERE e.id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) ORDER BY e.name;

-- Test 1: reset ventes sur A
SELECT public.admin_reset_establishment((:'establishment_a_id')::uuid,'ventes',:'establishment_a_name',true)->>'ok' AS reset_ventes_a_ok;
SELECT 'AFTER_VENTES_A' AS phase, e.name,
  (select count(*) from public.sales s where s.establishment_id=e.id) sales,
  (select count(*) from public.stock_movements sm where sm.establishment_id=e.id) stock_moves,
  (select count(*) from public.cheques c where c.establishment_id=e.id) cheques
FROM public.establishments e WHERE e.id IN ((:'establishment_a_id')::uuid,(:'establishment_b_id')::uuid) ORDER BY e.name;

-- Test 2: reset stocks sur A (A ventes déjà vidées, stock doit bouger, B inchangé)
SELECT public.admin_reset_establishment((:'establishment_a_id')::uuid,'stocks',:'establishment_a_name',true)->>'ok' AS reset_stocks_a_ok;

-- Test 3: reset cheques sur A
SELECT public.admin_reset_establishment((:'establishment_a_id')::uuid,'cheques',:'establishment_a_name',true)->>'ok' AS reset_cheques_a_ok;

-- Test 4: reset documents sur A (no-op acceptable si pas de docs)
SELECT public.admin_reset_establishment((:'establishment_a_id')::uuid,'documents',:'establishment_a_name',true)->>'ok' AS reset_documents_a_ok;

-- Test 5: reset complet sur A
SELECT public.admin_reset_establishment((:'establishment_a_id')::uuid,'complet',:'establishment_a_name',true)->>'ok' AS reset_complet_a_ok;

-- Vérification finale B inchangé par rapport au BEFORE attendu (B doit conserver ses fixtures)
SELECT 'FINAL' AS phase, e.name,
  (select count(*) from public.sales s where s.establishment_id=e.id AND s.reference='ZZ_FIXTURE_SALE_B') b_sale_fixture,
  (select count(*) from public.stock_movements sm where sm.establishment_id=e.id AND sm.reference='ZZ_FIXTURE_STOCK_B') b_stock_fixture,
  (select count(*) from public.cheques c where c.establishment_id=e.id AND c.id=('62' || substr(replace(:'establishment_b_id','-',''),1,30))::uuid) b_cheque_fixture
FROM public.establishments e WHERE e.id=(:'establishment_b_id')::uuid;

-- IMPORTANT: rollback pour ne laisser aucune trace
ROLLBACK;

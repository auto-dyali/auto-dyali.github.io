-- =====================================================================
-- TEST : upload DIRECT dans `etablissements` refusé pour anon/authenticated
-- Exécution : supabase db query --remote --yes -f <ce fichier>
-- Attendu : chaque INSERT direct échoue avec 42501 (row-level security),
--          le message citant `ad_storage_block_direct_insert`.
-- NOTE : ce script échoue VOLONTAIREMENT (les INSERT doivent être refusés).
--        Observer les messages d'erreur 42501 = SUCCESS du test.
-- =====================================================================

-- --- TEST 1 : authenticated (Manager étab A) → REFUSÉ -------------------
SELECT set_config('request.jwt.claims', '{"sub":"c3333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SELECT set_config('role', 'authenticated', true);
-- Attendu : ERROR 42501 "violates row-level security policy ad_storage_block_direct_insert"
INSERT INTO storage.objects (id, bucket_id, name, owner, created_at, updated_at, metadata)
VALUES (gen_random_uuid(), 'etablissements',
        'a1111111-1111-4111-8111-111111111111/autres/test-BLOQUE-authenticated.txt',
        'c3333333-3333-4333-8333-333333333333', now(), now(), '{}'::jsonb);

-- --- TEST 2 : anon → REFUSÉ ---------------------------------------------
SELECT set_config('role', 'anon', true);
-- Attendu : ERROR 42501 (row-level security)
INSERT INTO storage.objects (id, bucket_id, name, owner, created_at, updated_at, metadata)
VALUES (gen_random_uuid(), 'etablissements',
        'a1111111-1111-4111-8111-111111111111/autres/test-BLOQUE-anon.txt',
        'c3333333-3333-4333-8333-333333333333', now(), now(), '{}'::jsonb);

-- --- TEST 3 (contrôle négatif) : autre bucket NON affecté ----------------
-- Un INSERT dans un bucket autre que etablissements NE doit PAS être bloqué
-- par la policy restrictive (sa condition est vraie pour les autres buckets).
-- (Ici bucket 'documents' : refusé par ses propres policies préexistantes,
--  mais JAMAIS par ad_storage_block_direct_insert — vérifier le nom cit é.)
SELECT set_config('request.jwt.claims', '{"sub":"c3333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SELECT set_config('role', 'authenticated', true);
INSERT INTO storage.objects (id, bucket_id, name, owner, created_at, updated_at, metadata)
VALUES (gen_random_uuid(), 'documents', 'test-autre-bucket-non-bloque.txt',
        'c3333333-3333-4333-8333-333333333333', now(), now(), '{}'::jsonb);
-- Attendu : refus (default-deny RLS du bucket 'documents') MAIS le message
--          NE doit PAS citer ad_storage_block_direct_insert.

-- --- TEST 4 : service_role / postgres (Edge Function) → AUTORISÉ --------
-- Le circuit canonique (Edge Function upload-storage via service_role,
-- BYPASSRLS) doit pouvoir écrire. Testé via postgres (superuser BYPASSRLS,
-- équivalent au service_role pour RLS). INSERT + nettoyage dans la foulée.
-- NOTE : le DELETE direct est bloqué par le trigger protect_delete ; on
-- nettoie via la GUC storage.allow_delete_query='true' (mécanisme prévu).
SELECT set_config('role', 'postgres', true);
INSERT INTO storage.objects (id, bucket_id, name, owner, created_at, updated_at, metadata)
VALUES (gen_random_uuid(), 'etablissements',
        'a1111111-1111-4111-8111-111111111111/autres/test-AUTORISE-service-role.txt',
        'c3333333-3333-4333-8333-333333333333', now(), now(), '{}'::jsonb)
RETURNING id;
-- Attendu : 1 ligne retournée (INSERT autorisé — BYPASSRLS).
SELECT set_config('storage.allow_delete_query', 'true', true);
DELETE FROM storage.objects
WHERE name = 'a1111111-1111-4111-8111-111111111111/autres/test-AUTORISE-service-role.txt';
-- Attendu : DELETE 1 (nettoyage via la GUC prévue par le trigger).
-- =====================================================================
-- TEST : quota atomique RPC + isolation inter-établissements
-- Exécution : supabase db query --remote --yes -f <ce fichier>
-- Couvre : migration 20261225120000 (contrôle quota ATOMIQUE, verrou FOR UPDATE)
-- =====================================================================

-- --- TEST Q1 : sous quota → inscription RÉUSSIE -------------------------
SELECT set_config('request.jwt.claims', '{"sub":"c3333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SELECT set_config('role', 'authenticated', true);
-- Attendu : un uuid retourné (inscription OK)
SELECT public.register_establishment_storage_file(
  'a1111111-1111-4111-8111-111111111111', 'autres', 'etablissements',
  'a1111111-1111-4111-8111-111111111111/autres/test-Q1-sous-quota-' || floor(random()*1000000)::text || '.txt',
  1024
) AS q1_ok;

-- --- TEST Q2 : fichier > quota → REFUSÉ QUOTA_DEPASSE (53100) -----------
-- Plan standard = 1 Go (1073741824 octets). On tente 2 Go.
-- Attendu : ERROR 53100 "QUOTA_DEPASSE : quota ... utilisé ... fichier ..."
SELECT public.register_establishment_storage_file(
  'a1111111-1111-4111-8111-111111111111', 'autres', 'etablissements',
  'a1111111-1111-4111-8111-111111111111/autres/test-Q2-depasse.txt',
  2147483648
) AS q2_doit_echouer;

-- --- TEST Q3 : isolation — Manager B enregistre pour l'étab A → REFUSÉ --
-- Attendu : ERROR 42501 "ACCES_REFUSE : établissement hors périmètre."
SELECT set_config('request.jwt.claims', '{"sub":"e5555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
SELECT set_config('role', 'authenticated', true);
SELECT public.register_establishment_storage_file(
  'a1111111-1111-4111-8111-111111111111', 'autres', 'etablissements',
  'a1111111-1111-4111-8111-111111111111/autres/test-Q3-intrusion.txt',
  1024
) AS q3_doit_echouer;

-- --- TEST Q4 : isolation lecture — Manager B ne VOIT PAS les fichiers A --
-- Attendu : count = 0
SELECT set_config('request.jwt.claims', '{"sub":"e5555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
SELECT set_config('role', 'authenticated', true);
SELECT count(*) AS q4_b_voit_fichiers_de_a
FROM establishment_storage_files
WHERE establishment_id = 'a1111111-1111-4111-8111-111111111111';

-- =====================================================================
-- NOTE CONCURRENCE (test de vraie charge simultanée) :
-- Le verrou `SELECT ... FOR UPDATE` sur la ligne établissement (migration
-- 20261225120000) SÉRIALISE les enregistrements d'un même établissement :
-- deux transactions concurrentes ne peuvent pas lire le même `used_bytes`
-- puis(insertion concurrente) — la seconde attend le verrou de la première,
-- recalcule l'occupation, puis est refusée si le quota est atteint.
--
-- Un test de concurrence RÉEL (plusieurs requêtes simultanées) nécessite un
-- outil de charge (pgbench / 2 sessions psql simultanées / k6) hors de portée
-- d'un seul `supabase db query` (séquentiel).Procédure recommandée :
--   pgbench -N -c 4 -j 4 -T 10 -f test_concurrence.sql <db-url-staging>
-- où test_concurrence.sql ouvre des transactions concurrentes appelant
-- register_establishment_storage_file près de la limite. Attendu : aucun
-- dépassement du quota (toutes les inserions au-delà sont refusées 53100).
-- =====================================================================
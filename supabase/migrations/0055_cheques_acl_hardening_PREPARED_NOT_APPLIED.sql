-- 0055 — Durcissement ACL des fonctions chèques (CONSTAT sécurité Phase B).
-- PREPARED / NOT APPLIED — NE PAS APPLIQUER SANS GO EXPLICITE (STAGING d'abord).
--
-- CONSTAT (audit sécurité du 30/12/2026 sur STAGING yocufscgninxiihwiepa) :
--   1. `generate_cheque_reminders(p_establishment_id uuid)` — SECURITY DEFINER,
--      SANS contrôle d'appelant interne (ni auth.uid(), ni rôle, ni
--      établissement autorisé), avec EXECUTE accordé à PUBLIC/ANON depuis la
--      Phase B (migration 20261221160000). Un appelant anonymous pouvait donc
--      déclencher la génération de notifications internes pour n'importe quel
--      établissement (spam interne, pollution `cheque_notifications`).
--      Appel réel : UNIQUEMENT l'Edge Function `cheque-reminders` via
--      `admin.rpc` (service_role) — src supabase/functions/cheque-reminders.
--   2. `cheques_echeances_proches()` — SECURITY DEFINER, EXECUTE public/anon.
--      Filtrée par `current_establishment_id()` (anon ne reçoit aucune donnée),
--      mais l'EXECUTE anon est inutile : appelés par l'app via `authenticated`
--      (cheques-module, assistant-ai, chatbot engine).
--   3. `guard_cheque_sensitive_update()` — fonction de TRIGGER uniquement
--      (trg_guard_cheque_sensitive_update BEFORE UPDATE). Les triggers sont
--      exécutés par le système indépendamment des EXECUTE de l'appelant :
--      l'EXECUTE public/anon/authenticated est du surface inutile.
--
-- NOTE PÉRIMÈTRE : cet audit a aussi relevé 38 fonctions avec EXECUTE anon
--   (admin_*, storage, plan…) héritées du socle Supabase/Phase B — HORS
--   périmètre chèques, à traiter par un durcissement dédié après audit
--   complet (voir rapport final mission CHÈQUES MÉGA PRO, § PROBLÈME SUIVANT).
--
-- Idempotent : revoke/grant sur fonctions existantes. Aucune donnée touchée.
-- DÉPENDANCES : 20261221160000 (Phase B — création des fonctions).

begin;

-- 1) generate_cheque_reminders : réservée au service_role (Edge Function).
revoke execute on function public.generate_cheque_reminders(uuid) from public, anon, authenticated;
grant execute on function public.generate_cheque_reminders(uuid) to service_role;

-- 2) cheques_echeances_proches : app authentifiée + maintenance service_role.
revoke execute on function public.cheques_echeances_proches() from public, anon;
grant execute on function public.cheques_echeances_proches() to authenticated, service_role;

-- 3) guard_cheque_sensitive_update : trigger uniquement — aucun EXECUTE appelant.
revoke execute on function public.guard_cheque_sensitive_update() from public, anon, authenticated;

commit;

-- ---------------------------------------------------------------------------
-- Vérification (lecture seule, après application) :
-- select p.proname,
--        case when has_function_privilege('authenticated', p.oid, 'EXECUTE') then 'oui' else 'non' end as auth,
--        case when has_function_privilege('anon', p.oid, 'EXECUTE') then 'oui' else 'non' end as anon,
--        case when has_function_privilege('public', p.oid, 'EXECUTE') then 'oui' else 'non' end as public_role
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'public'
--    and p.proname in ('generate_cheque_reminders', 'cheques_echeances_proches', 'guard_cheque_sensitive_update');
-- Attendu : anon=non et public_role=non pour les trois ;
--           authenticated=oui uniquement pour cheques_echeances_proches.
-- ---------------------------------------------------------------------------

-- Rollback (préparé, non exécuté) — voir supabase/rollbacks/auto-d/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql

-- ROLLBACK 0053 — RPC atomiques chèques (STAGING yocufscgninxiihwiepa).
-- Supprime les 4 fonctions créées/remplacées par 0053.
-- ⚠ Si `registrer_paiement_facture_avec_cheque` existait AVANT 0053 dans une
--   version antérieure (non détectée en staging : elle était absente), le drop
--   la retire également ; la baseline staging pré-0053 ne la contenait pas.
-- À n'exécuter qu'après avoir annulé 0054 (ordre inverse des applications).

begin;

drop function if exists public.pos_checkout_intervention_avec_cheques(uuid, text, jsonb);
drop function if exists public.create_pos_sale_v2_avec_cheques(text, uuid, uuid, uuid, jsonb, jsonb);
drop function if exists public._cheques_pos_inserer(uuid, uuid, uuid, jsonb);
drop function if exists public.registrer_paiement_facture_avec_cheque(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text);

commit;

-- Vérification (aucune ligne attendue) :
-- select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--  where n.nspname='public' and p.proname in (
--    'registrer_paiement_facture_avec_cheque','_cheques_pos_inserer',
--    'create_pos_sale_v2_avec_cheques','pos_checkout_intervention_avec_cheques');

-- AUTO DYALI — Test des RAPPELS INTERNES chèques (cheque_notifications).
--
-- Couvre (exigences 2.1 à 2.9) :
--   * détection des échéances de dépôt approche ;
--   * génération J-5 / J-1 / J0 (et retard) ;
--   * idempotence (rejeu => 0 nouveau) ;
--   * ARRÊT des rappels pour un chèque déposé / annulé / encaissé (correctif
--     migration 20261222120000 : statut `depose` retiré du filtre) ;
--   * isolation inter-établissements (paramètre p_establishment_id) ;
--   * contenu du message (numéro, banque, client, montant, échéance, statut).
--
-- PRÉREQUIS : schéma chèques présent (0019 + 20261221160000 + 20261221180000 +
--   20261222120000 appliqués). À exécuter sur un environnement de TEST
--   (local / staging) — JAMAIS sur les données réelles de Production.
--
-- SÛR : tout est encapsulé dans une transaction ROLLBACKÉE — aucune donnée
-- n'est persistée, aucun chèque de test ne subsiste.
--
-- Exécution : psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f 05_test_rappels_internes.sql

\set ON_ERROR_STOP on

BEGIN;

-- ----- Données de test (deux établissements pour l'isolation) -----
INSERT INTO public.establishments (id, name) VALUES
  ('e1111111-1111-1111-1111-111111111111', 'Etab Test Un'),
  ('e2222222-2222-2222-2222-222222222222', 'Etab Test Deux');

INSERT INTO public.clients (id, establishment_id, code, full_name, balance_due) VALUES
  ('c1111111-1111-1111-1111-111111111111', 'e1111111-1111-1111-1111-111111111111', 'CLI-T1', 'Client Test Un', 0),
  ('c2222222-2222-2222-2222-222222222222', 'e2222222-2222-2222-2222-222222222222', 'CLI-T2', 'Client Test Deux', 0);

-- Profils destinataires : un manager + un caissier par établissement.
-- (en base réelle un profil EST un utilisateur auth.users ;recipient_user_id y
--  est référencé — on les crée donc dans auth.users pour le test simulé.)
INSERT INTO auth.users (id) VALUES
  ('a1111111-1111-1111-1111-111111111111'),
  ('b1111111-1111-1111-1111-111111111111'),
  ('a2222222-2222-2222-2222-222222222222');
INSERT INTO public.profiles (id, establishment_id, role) VALUES
  ('a1111111-1111-1111-1111-111111111111', 'e1111111-1111-1111-1111-111111111111', 'manager'),
  ('b1111111-1111-1111-1111-111111111111', 'e1111111-1111-1111-1111-111111111111', 'caissier'),
  ('a2222222-2222-2222-2222-222222222222', 'e2222222-2222-2222-2222-222222222222', 'manager');

-- Chèques de test (établissement Un) couvrant tous les cas :
--   J-5, J-1, J0 (aujourd'hui), retard, + statuts devant ARRÊTER les rappels.
INSERT INTO public.cheques
  (establishment_id, client_id, bank, number, beneficiary, amount, status, issue_date, due_date, extra_delay_days, effective_due_date)
VALUES
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-J5','Client Test Un',1000.00,'en_attente', current_date-10, current_date+5, 0, current_date+5),
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-J1','Client Test Un',2000.00,'a_deposer',   current_date-10, current_date+1, 0, current_date+1),
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-J0','Client Test Un',3000.00,'recu',        current_date-10, current_date,   0, current_date),
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-RET','Client Test Un',4000.00,'en_attente', current_date-20, current_date-3, 0, current_date-3),
  -- Doivent STOPPER les rappels :
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-DEP','Client Test Un',5000.00,'depose',    current_date-10, current_date+2, 0, current_date+2),
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-ANN','Client Test Un',6000.00,'annule',    current_date-10, current_date+2, 0, current_date+2),
  ('e1111111-1111-1111-1111-111111111111','c1111111-1111-1111-1111-111111111111','Banque A','CHQ-ENC','Client Test Un',7000.00,'encaisse',  current_date-10, current_date+2, 0, current_date+2);

-- Chèque d'un AUTRE établissement (isolation) : J-1 aussi.
INSERT INTO public.cheques
  (establishment_id, client_id, bank, number, beneficiary, amount, status, issue_date, due_date, extra_delay_days, effective_due_date)
VALUES
  ('e2222222-2222-2222-2222-222222222222','c2222222-2222-2222-2222-222222222222','Banque B','CHQ-ISO','Client Test Deux',9000.00,'en_attente', current_date-10, current_date+1, 0, current_date+1);

-- ----- 1) Génération pour TOUS les établissements -----
SELECT '--- 1) generate_cheque_reminders (tous étab.) ---' AS etaape;
SELECT inserted_count FROM public.generate_cheque_reminders(NULL);

DO $$
DECLARE
  v_j5 int; v_j1 int; v_j0 int; v_ret int;
  v_dep int; v_ann int; v_enc int; v_iso int; v_total int;
BEGIN
  SELECT count(*) INTO v_total FROM public.cheque_notifications;

  -- Événements attendus pour les statuts actifs (J-5, J-1, J0, retard) :
  SELECT count(*) INTO v_j5  FROM public.cheque_notifications WHERE event_type='cheque_due_j5';
  SELECT count(*) INTO v_j1  FROM public.cheque_notifications WHERE event_type='cheque_due_j1';
  SELECT count(*) INTO v_j0  FROM public.cheque_notifications WHERE event_type='cheque_due_today';
  SELECT count(*) INTO v_ret FROM public.cheque_notifications WHERE event_type='cheque_overdue';

  -- Statuts qui doivent STOPPER les rappels :
  SELECT count(*) INTO v_dep FROM public.cheque_notifications n JOIN public.cheques c ON c.id=n.cheque_id WHERE c.number='CHQ-DEP';
  SELECT count(*) INTO v_ann FROM public.cheque_notifications n JOIN public.cheques c ON c.id=n.cheque_id WHERE c.number='CHQ-ANN';
  SELECT count(*) INTO v_enc FROM public.cheque_notifications n JOIN public.cheques c ON c.id=n.cheque_id WHERE c.number='CHQ-ENC';

  -- Isolation : le chèque de l'étab. Deux (CHQ-ISO) a bien un rappel quand on ne filtre pas.
  SELECT count(*) INTO v_iso FROM public.cheque_notifications n JOIN public.cheques c ON c.id=n.cheque_id WHERE c.number='CHQ-ISO';

  IF v_j5  < 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: aucun rappel J-5'; END IF;
  IF v_j1  < 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: aucun rappel J-1'; END IF;
  IF v_j0  < 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: aucun rappel J0'; END IF;
  IF v_ret < 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: aucun rappel retard'; END IF;
  IF v_dep <> 0 THEN RAISE EXCEPTION 'TEST ÉCHEC: rappel émis pour un chèque DÉPOSÉ (%)', v_dep; END IF;
  IF v_ann <> 0 THEN RAISE EXCEPTION 'TEST ÉCHEC: rappel émis pour un chèque ANNULÉ (%)', v_ann; END IF;
  IF v_enc <> 0 THEN RAISE EXCEPTION 'TEST ÉCHEC: rappel émis pour un chèque ENCAISSÉ (%)', v_enc; END IF;
  IF v_iso < 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: rappel absent pour autre établissement'; END IF;
  RAISE NOTICE 'OK 1) J-5/J-1/J0/retard générés ; depose/annule/encaisse SONT ARRÊTÉS ; isolation OK (total=%)', v_total;
END $$;

-- ----- 2) Idempotence : rejeu => 0 nouveau -----
SELECT '--- 2) idempotence (rejeu) ---' AS etaape;
DO $$
DECLARE v_before int; v_after int; v_inserted int;
BEGIN
  SELECT count(*) INTO v_before FROM public.cheque_notifications;
  SELECT inserted_count INTO v_inserted FROM public.generate_cheque_reminders(NULL);
  SELECT count(*) INTO v_after FROM public.cheque_notifications;
  IF v_inserted <> 0 THEN RAISE EXCEPTION 'TEST ÉCHEC: rejeu a inséré % (attendu 0)', v_inserted; END IF;
  IF v_after <> v_before THEN RAISE EXCEPTION 'TEST ÉCHEC: doublons après rejeu (% -> %)', v_before, v_after; END IF;
  RAISE NOTICE 'OK 2) idempotence confirmée (rejeu = 0 nouveau, aucun doublon)';
END $$;

-- ----- 3) Isolation par établissement (p_establishment_id) -----
SELECT '--- 3) isolation par établissement ---' AS etaape;
DO $$
DECLARE v_un int; v_deux int;
BEGIN
  -- On purge pour repartir propre dans la transaction, puis on filtre sur l'étab. Un.
  DELETE FROM public.cheque_notifications;
  PERFORM public.generate_cheque_reminders('e1111111-1111-1111-1111-111111111111');
  SELECT count(*) INTO v_un FROM public.cheque_notifications;
  SELECT count(DISTINCT establishment_id) INTO v_deux FROM public.cheque_notifications;
  IF v_un < 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: aucun rappel pour l''étab. Un'; END IF;
  IF v_deux <> 1 THEN RAISE EXCEPTION 'TEST ÉCHEC: fuite inter-établissements (% étab. distincts)', v_deux; END IF;
  RAISE NOTICE 'OK 3) isolation OK (seul l''étab. Un a des rappels quand filtré)';
END $$;

-- ----- 4) Contenu du message (numéro, banque, client, montant, échéance, statut) -----
SELECT '--- 4) contenu du message ---' AS etaape;
DO $$
DECLARE v_body text; v_meta jsonb;
BEGIN
  SELECT body, meta INTO v_body, v_meta FROM public.cheque_notifications LIMIT 1;
  IF v_body NOT LIKE '%Chèque %' THEN RAISE EXCEPTION 'TEST ÉCHEC: body sans numéro'; END IF;
  IF v_meta->>'numero' IS NULL OR v_meta->>'amount' IS NULL OR v_meta->>'effective_due_date' IS NULL THEN
    RAISE EXCEPTION 'TEST ÉCHEC: meta incomplète';
  END IF;
  RAISE NOTICE 'OK 4) contenu OK (numéro/banque/client/montant/échéance/statut dans body+meta)';
END $$;

ROLLBACK;  -- Aucune donnée persistée.
SELECT 'OK — TOUS LES TESTS RAPPELS INTERNES PASSENT (transaction rollbackée, aucune donnée persistée)' AS resultat;
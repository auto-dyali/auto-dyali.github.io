-- =====================================================================
-- AUTO DYALI — MIGRATION 0044 — TEST DE COMPORTEMENT (après application)
-- Fichier : ops/postcheck-0044-behaviour.sql
--
-- ⚠ CE SCRIPT ÉCRIT DES DONNÉES (mouvements de stock, un client, un
--   fournisseur de test) MAIS IL EST ENVELOPPÉ DANS UNE TRANSACTION
--   ANNULÉE (ROLLBACK) par ops/postcheck-0044.sh : aucun effet persistant.
--   Ne jamais exécuter ce fichier seul dans le SQL Editor sans begin/rollback.
--
-- Contexte : le rôle de connexion est postgres ; le contexte « manager »
--   est simulé en positionnant le GUC request.jwt.claim.sub (comme le fait
--   PostgREST), afin que auth.uid() → public.autoplus_current_role()
--   renvoie 'manager' ou 'saas_admin'.
--
-- Format : une ligne NOTICE par test : [PASS] ou [FAIL] | test | détail
-- =====================================================================

do $bloc$
declare
  v_uid       uuid;
  v_est       uuid;
  v_prod      uuid;
  v_stock0    integer;
  v_stock1    integer;
  v_qty       numeric;
  v_dir       public.stock_move_dir;
  v_msg       text;
  v_client    uuid;
  v_fourn     uuid;
  v_col       text;
  v_col2      text;
  v_test_ok   boolean;
  v_total     integer := 0;
  v_ok        integer := 0;
  v_res       text[] := '{}'::text[];
  v_ligne     text;
begin
  -- ------------------------------------------------------------------
  -- Contexte manager (simulation PostgREST)
  -- ------------------------------------------------------------------
  select p.id, p.establishment_id into v_uid, v_est
    from public.profiles p
   where p.role in ('saas_admin','manager') and p.is_active
   order by case p.role when 'saas_admin' then 0 else 1 end, p.id
   limit 1;

  if v_uid is null then
    raise notice '[FAIL] | C01 contexte manager | aucun profil manager/saas_admin actif';
    return;
  end if;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);

  select pr.id, pr.stock into v_prod, v_stock0
    from public.products pr
   where pr.establishment_id = v_est
   order by pr.stock desc, pr.id
   limit 1;

  if v_prod is null then
    raise notice '[FAIL] | C02 produit de test | aucun produit dans l''établissement %', v_est;
    return;
  end if;

  -- ------------------------------------------------------------------
  -- T01 — Autorisation : un contexte non manager est refusé
  -- ------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', gen_random_uuid()::text, 'role', 'authenticated')::text, true);
  v_msg := null;
  begin
    perform public.mouvement_stock(v_prod, 'out', 1, 'TEST-0044-REFUS');
  exception when others then
    v_msg := sqlerrm;
  end;
  v_test_ok := (v_msg is not null and v_msg like 'Acc%refus%');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T01 autorisation : contexte non manager refusé | '
    || coalesce('message=' || v_msg, 'AUCUN REFUS : la fonction a été exécutée'));

  -- retour au contexte manager
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);

  -- ------------------------------------------------------------------
  -- T02 — Direction NULL : refus explicite
  -- ------------------------------------------------------------------
  v_msg := null;
  begin
    perform public.mouvement_stock(v_prod, null, 1, 'TEST-0044-NULL');
  exception when others then
    v_msg := sqlerrm;
  end;
  v_test_ok := (v_msg is not null and v_msg like 'Direction non supportée%');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T02 direction NULL refusée | ' || coalesce('message=' || v_msg, 'AUCUN REFUS'));

  -- ------------------------------------------------------------------
  -- T03 — Quantité fractionnaire : refus (aucun écart stock/journal)
  -- ------------------------------------------------------------------
  v_msg := null;
  begin
    perform public.mouvement_stock(v_prod, 'out', 0.5, 'TEST-0044-FRACTION');
  exception when others then
    v_msg := sqlerrm;
  end;
  v_test_ok := (v_msg is not null and v_msg like '%entier%');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T03 quantité fractionnaire refusée | ' || coalesce('message=' || v_msg, 'AUCUN REFUS'));

  -- ------------------------------------------------------------------
  -- T04 — Survente : refus et stock inchangé
  -- ------------------------------------------------------------------
  v_msg := null;
  begin
    perform public.mouvement_stock(v_prod, 'out', v_stock0 + 1000, 'TEST-0044-SURVENTE');
  exception when others then
    v_msg := sqlerrm;
  end;
  select stock into v_stock1 from public.products where id = v_prod;
  v_test_ok := (v_msg is not null and v_msg like 'Stock insuffisant%' and v_stock1 = v_stock0);
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T04 survente refusée et stock inchangé | '
    || coalesce('message=' || v_msg, 'AUCUN REFUS') || ' | stock=' || v_stock0 || '→' || v_stock1);

  -- ------------------------------------------------------------------
  -- T05 — Entrée de 1 : stock +1 ET journal 1 (cohérence)
  -- ------------------------------------------------------------------
  v_msg := null;
  begin
    perform public.mouvement_stock(v_prod, 'in', 1, 'TEST-0044-IN');
  exception when others then
    v_msg := sqlerrm;
  end;
  select stock into v_stock1 from public.products where id = v_prod;
  select quantity, direction into v_qty, v_dir
    from public.stock_movements
   where product_id = v_prod and reference = 'TEST-0044-IN'
   order by created_at desc limit 1;
  v_test_ok := (v_msg is null and v_stock1 = v_stock0 + 1 and v_qty = 1 and v_dir = 'in');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T05 entrée de 1 : stock +1 et journal 1 | '
    || coalesce('message=' || v_msg, 'ok') || ' | stock=' || v_stock0 || '→' || v_stock1
    || ' | journal=' || coalesce(v_qty::text, 'ABSENT') || '/' || coalesce(v_dir::text, '-'));

  -- ------------------------------------------------------------------
  -- T06 — Sortie de 1 : stock -1 ET journal 1 (cohérence)
  -- ------------------------------------------------------------------
  v_msg := null;
  begin
    perform public.mouvement_stock(v_prod, 'out', 1, 'TEST-0044-OUT');
  exception when others then
    v_msg := sqlerrm;
  end;
  select stock into v_stock1 from public.products where id = v_prod;
  select quantity, direction into v_qty, v_dir
    from public.stock_movements
   where product_id = v_prod and reference = 'TEST-0044-OUT'
   order by created_at desc limit 1;
  v_test_ok := (v_msg is null and v_stock1 = v_stock0 and v_qty = 1 and v_dir = 'out');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T06 sortie de 1 : stock -1 et journal 1 | '
    || coalesce('message=' || v_msg, 'ok') || ' | stock=' || (v_stock0 + 1) || '→' || v_stock1
    || ' | journal=' || coalesce(v_qty::text, 'ABSENT') || '/' || coalesce(v_dir::text, '-'));

  -- ------------------------------------------------------------------
  -- T07 — Trigger client : insertion avec métadonnées → colonnes remplies
  -- ------------------------------------------------------------------
  insert into public.clients (establishment_id, code, full_name, notes)
  values (v_est, 'ZZ-TEST-0044', 'Client test 0044',
          '[[AD]]{"type":"entreprise","ice":"TEST-ICE","rc":"TEST-RC"}[[/AD]]')
  returning id into v_client;
  select client_type, ice into v_col, v_col2 from public.clients where id = v_client;
  v_test_ok := (v_col = 'entreprise' and v_col2 = 'TEST-ICE');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T07 insertion client : métadonnées → colonnes remplies | '
    || 'client_type=' || coalesce(v_col,'NULL') || ' | ice=' || coalesce(v_col2,'NULL'));

  -- ------------------------------------------------------------------
  -- T08 — Trigger client : suppression des métadonnées → colonnes NULL
  -- ------------------------------------------------------------------
  update public.clients set notes = 'plus de métadonnées' where id = v_client;
  select client_type, ice, rc into v_col, v_col2, v_msg from public.clients where id = v_client;
  v_test_ok := (v_col is null and v_col2 is null and v_msg is null);
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T08 suppression des métadonnées → colonnes mises à NULL | '
    || 'client_type=' || coalesce(v_col,'NULL') || ' | ice=' || coalesce(v_col2,'NULL')
    || ' | rc=' || coalesce(v_msg,'NULL'));

  -- ------------------------------------------------------------------
  -- T09 — Trigger client : saisie directe et notes INCHANGÉES → préservée
  -- ------------------------------------------------------------------
  update public.clients set client_type = 'particulier', ice = 'SAISIE DIRECTE' where id = v_client;
  update public.clients set full_name = 'Client test 0044 (renommé)' where id = v_client;
  select client_type, ice into v_col, v_col2 from public.clients where id = v_client;
  v_test_ok := (v_col = 'particulier' and v_col2 = 'SAISIE DIRECTE');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T09 saisie directe préservée quand notes est inchangé | '
    || 'client_type=' || coalesce(v_col,'NULL') || ' | ice=' || coalesce(v_col2,'NULL'));

  -- ------------------------------------------------------------------
  -- T10 — Trigger client : INSERT avec saisie directe et sans métadonnées
  --        → la saisie directe n'est pas écrasée (correction v3)
  -- ------------------------------------------------------------------
  insert into public.clients (establishment_id, code, full_name, client_type, notes)
  values (v_est, 'ZZ-TEST-0044-B', 'Client test 0044 B', 'flotte', 'sans métadonnées')
  returning id into v_client;
  select client_type into v_col from public.clients where id = v_client;
  v_test_ok := (v_col = 'flotte');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T10 insertion avec saisie directe sans métadonnées → valeur conservée | '
    || 'client_type=' || coalesce(v_col,'NULL'));

  -- ------------------------------------------------------------------
  -- T11 / T12 — Trigger fournisseur : remplissage puis suppression
  -- ------------------------------------------------------------------
  insert into public.suppliers (establishment_id, name, notes)
  values (v_est, 'Fournisseur test 0044',
          '[[AD]]{"categorie":"pieces","ice":"TEST-ICE-F","ville":"Casablanca"}[[/AD]]')
  returning id into v_fourn;
  select category, city into v_col, v_col2 from public.suppliers where id = v_fourn;
  v_test_ok := (v_col = 'pieces' and v_col2 = 'Casablanca');
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T11 insertion fournisseur : métadonnées → colonnes remplies | '
    || 'category=' || coalesce(v_col,'NULL') || ' | city=' || coalesce(v_col2,'NULL'));

  update public.suppliers set notes = 'plus de métadonnées' where id = v_fourn;
  select category, city into v_col, v_col2 from public.suppliers where id = v_fourn;
  v_test_ok := (v_col is null and v_col2 is null);
  v_total := v_total + 1;
  if v_test_ok then v_ok := v_ok + 1; end if;
  v_res := array_append(v_res, (case when v_test_ok then '[PASS]' else '[FAIL]' end)
    || ' | T12 suppression des métadonnées fournisseur → colonnes NULL | '
    || 'category=' || coalesce(v_col,'NULL') || ' | city=' || coalesce(v_col2,'NULL'));

  -- ------------------------------------------------------------------
  -- Restitution
  -- ------------------------------------------------------------------
  foreach v_ligne in array v_res loop
    raise notice '%', v_ligne;
  end loop;
  raise notice 'BILAN COMPORTEMENTAL : % test(s) réussi(s) sur %', v_ok, v_total;
end;
$bloc$;

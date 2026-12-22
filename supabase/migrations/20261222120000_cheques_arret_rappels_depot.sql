-- AUTO DYALI — Chèques : arrêt des rappels internes dès que le chèque est déposé.
--
-- Défaut corrigé (exigence « Arrêt des rappels lorsque le chèque est déposé,
-- annulé ou n'est plus concerné ») : `generate_cheque_reminders` émettait des
-- rappels (retard / J0 / J-1 / J-5) même pour les chèques au statut `depose`,
-- alors que le dépôt est réalisé — le rappel « déposez votre chèque » n'a plus
-- de sens. Le statut `depose` est retiré du filtre. Les statuts `encaisse`,
-- `rejete`, `annule` étaient déjà exclus (inchangés).
--
-- Seuls les statuts « avant dépôt » déclenchent désormais un rappel :
--   en_attente, recu, a_deposer.
--
-- AUCUNE donnée supprimée : l'historique `cheque_notifications` déjà généré est
-- conservé (traçabilité). Seule la génération de NOUVEAUX rappels pour les
-- chèques déposés est stoppée. La fonction reste idempotente (event_key unique).
--
-- Nouvelle migration corrective (aucune migration historique modifiée).
-- Idempotente. À exécuter APRÈS 20261221160000 (qui crée la fonction).

begin;

create or replace function public.generate_cheque_reminders(p_establishment_id uuid DEFAULT NULL)
returns table(inserted_count integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer := 0;
  v_row record;
  v_eff date;
  v_j integer;
  v_event text;
  v_title text;
  v_severity text;
  v_bucket text;
  v_body text;
  v_rec record;
begin
  for v_row in
    select c.id, c.establishment_id, c.number, c.bank, c.beneficiary, c.amount,
           c.due_date, c.extra_delay_days, c.effective_due_date, c.status,
           cl.full_name as client_name
      from public.cheques c
      left join public.clients cl on cl.id = c.client_id
     -- `depose` retiré : un chèque déposé ne déclenche plus de rappel (exigence 2.7).
     where c.status in ('en_attente','recu','a_deposer')
       and (p_establishment_id is null or c.establishment_id = p_establishment_id)
  loop
    v_eff := coalesce(v_row.effective_due_date,
              case when v_row.due_date is null then null
                   else (v_row.due_date + (coalesce(v_row.extra_delay_days,0) * interval '1 day'))::date end);
    if v_eff is null then continue; end if;
    v_j := (v_eff - current_date);

    if v_j < 0 then
      v_event := 'cheque_overdue'; v_title := 'Chèque en retard — '||v_row.number; v_severity := 'critical';
    elsif v_j = 0 then
      v_event := 'cheque_due_today'; v_title := 'Échéance du jour — '||v_row.number; v_severity := 'critical';
    elsif v_j = 1 then
      v_event := 'cheque_due_j1'; v_title := 'Échéance J-1 — '||v_row.number; v_severity := 'warning';
    elsif v_j <= 5 then
      v_event := 'cheque_due_j5'; v_title := 'Échéance J-5 — '||v_row.number; v_severity := 'warning';
    else
      continue;
    end if;

    v_bucket := v_event || ':' || v_eff::text;
    v_body := 'Chèque '||v_row.number||' ('||v_row.bank||') — '||coalesce(v_row.client_name, v_row.beneficiary)||' — '||to_char(v_row.amount,'FM999999990.00')||' MAD. Échéance effective: '||to_char(v_eff,'DD/MM/YYYY')||'. Statut: '||v_row.status||'. Ouvrir: /tableau-de-bord/cheques?open='||v_row.number;

    for v_rec in
      select p.id as user_id, p.role
        from public.profiles p
       where p.establishment_id = v_row.establishment_id
         and p.role::text in ('manager','caissier')
    loop
      insert into public.cheque_notifications (
        establishment_id, cheque_id, recipient_user_id, recipient_role,
        event_type, event_key, title, body, severity, status, meta
      ) values (
        v_row.establishment_id, v_row.id, v_rec.user_id, v_rec.role,
        v_event, v_row.id::text || ':' || v_event || ':' || v_rec.user_id::text || ':' || v_bucket,
        v_title, v_body, v_severity, 'pending',
        jsonb_build_object('numero', v_row.number, 'bank', v_row.bank, 'amount', v_row.amount, 'effective_due_date', v_eff)
      )
      on conflict (event_key) do nothing;
      if found then v_inserted := v_inserted + 1; end if;
    end loop;
  end loop;

  return query select v_inserted;
end;
$$;

comment on function public.generate_cheque_reminders(uuid) IS
  'Rappels internes chèques (retard/J0/J-1/J-5) vers cheque_notifications, idempotents par event_key. N''émet plus de rappel pour un chèque déposé (statut depose retiré du filtre). Réservé aux statuts avant dépôt : en_attente, recu, a_deposer.';

revoke all on function public.generate_cheque_reminders(uuid) from public, anon;
grant execute on function public.generate_cheque_reminders(uuid) to authenticated;

commit;
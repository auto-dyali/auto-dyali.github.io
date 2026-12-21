-- AUTO DYALI — Module CHÈQUES : alignement Production sur l'état Staging (Phase B).
--
-- Contexte : le module CHÈQUES (table `cheques` de 0019 + UI Phase B + liaison POS)
-- a été développé et testé sur STAGING (yocufscgninxiihwiepa), mais sa table de
-- base `cheques` (0019) et ses objets complémentaires n'ont JAMAIS été versionnés
-- ni appliqués en PRODUCTION (nxmsqqoflskfajqrqddw). Cette migration formalise
-- fidèlement — d'après le DDL réel relevé en Staging — les objets absents du dépôt :
--   * colonnes étendues de `cheques` (titulaire, dépôt, délai, échéance effective,
--     validation) + constraint de statut enrichie (8 statuts) ;
--   * tables `cheque_messages`, `cheque_notifications`, `cheque_events` ;
--   * fonctions `cheques_echeances_proches` (échéance effective), `generate_cheque_reminders`,
--     `guard_cheque_sensitive_update` (garde-fou des statuts sensibles) ;
--   * trigger `trg_guard_cheque_sensitive_update` ;
--   * RLS / index / grants.
--
-- DÉPENDANCE : `0019_cheques.sql` (table de base `cheques`) doit être appliquée AVANT.
-- Cette migration est idempotente (add column if not exists, create ... if not exists,
-- drop policy/trigger if exists, create or replace function) et NON DESTRUCTIVE
-- (aucune donnée supprimée ; seul le constraint de statut est remplacé par une
-- version ÉLARGIE qui contient les valeurs précédentes).
--
-- À exécuter dans le SQL Editor Supabase (compte propriétaire) ou via psql.

begin;

create extension if not exists pgcrypto;
create extension if not exists "uuid-ossp";

-- ---------------------------------------------------------------------
-- 1. `cheques` : colonnes étendues (Phase B) + statut enrichi.
--    La table de base vient de 0019. On ne fait qu'ALTÉRER (non destructif).
-- ---------------------------------------------------------------------
alter table public.cheques
  add column if not exists holder                text,
  add column if not exists deposit_planned_date  date,
  add column if not exists deposit_actual_date   date,
  add column if not exists extra_delay_days      integer not null default 0,
  add column if not exists effective_due_date    date,
  add column if not exists validated_at          timestamptz,
  add column if not exists validated_by          uuid;

comment on column public.cheques.holder IS 'Titulaire / émetteur du chèque.';
comment on column public.cheques.deposit_planned_date IS 'Date prévue de dépôt.';
comment on column public.cheques.deposit_actual_date IS 'Date réelle de dépôt (preuve de dépôt).';
comment on column public.cheques.extra_delay_days IS 'Délai supplémentaire manuel accordé (jours). La date d''origine (due_date) n''est jamais modifiée.';
comment on column public.cheques.effective_due_date IS 'Date d''échéance effective = due_date + extra_delay_days. Référence pour les rappels.';
comment on column public.cheques.validated_at IS 'Horodatage de la validation du chèque (action distincte de l''envoi du message).';
comment on column public.cheques.validated_by IS 'Utilisateur ayant validé le chèque.';

-- Constraint de statut : remplacé par la version ÉLARGIE (contient les 4 valeurs
-- d'origine + recu, a_deposer, depose, remis_fournisseur). Non destructif : aucune
-- ligne existante ne viole la version étendue (elle englobe l'ancienne).
alter table public.cheques drop constraint if exists cheques_status_check;
alter table public.cheques
  add constraint cheques_status_check
  check (status in ('recu','en_attente','a_deposer','depose','encaisse','rejete','remis_fournisseur','annule'));

alter table public.cheques drop constraint if exists cheques_extra_delay_days_check;
alter table public.cheques
  add constraint cheques_extra_delay_days_check check (extra_delay_days >= 0);

-- Clé étrangère de validation (validated_by -> auth.users).
alter table public.cheques drop constraint if exists cheques_validated_by_fkey;
alter table public.cheques
  add constraint cheques_validated_by_fkey
  foreign key (validated_by) references auth.users(id) on delete set null;

-- ---------------------------------------------------------------------
-- 2. Table `cheque_messages` — messages client liés à un chèque.
-- ---------------------------------------------------------------------
create table if not exists public.cheque_messages (
  id                   uuid primary key default uuid_generate_v4(),
  establishment_id     uuid not null references public.establishments(id) on delete cascade,
  cheque_id            uuid not null references public.cheques(id) on delete cascade,
  client_id            uuid references public.clients(id) on delete set null,
  actor_id             uuid references auth.users(id) on delete set null,
  channel              text not null check (channel in ('whatsapp','sms')),
  body                 text not null,
  status               text not null default 'a_envoyer' check (status in ('a_envoyer','envoye','echec')),
  provider             text,
  provider_message_id  text,
  provider_response    jsonb,
  error_message        text,
  sent_at              timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
comment on table public.cheque_messages is 'Messages client liés à un chèque. Statut envoye uniquement sur confirmation fournisseur.';
create index if not exists cheque_messages_cheque_idx on public.cheque_messages (cheque_id, created_at desc);
create index if not exists cheque_messages_status_idx on public.cheque_messages (status);

alter table public.cheque_messages enable row level security;
drop policy if exists cheque_messages_tenant on public.cheque_messages;
create policy cheque_messages_tenant on public.cheque_messages
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

-- ---------------------------------------------------------------------
-- 3. Table `cheque_notifications` — notifications internes (manager/caisse),
--    idempotentes par event_key (utilisées par generate_cheque_reminders).
-- ---------------------------------------------------------------------
create table if not exists public.cheque_notifications (
  id                 uuid primary key default uuid_generate_v4(),
  establishment_id   uuid not null references public.establishments(id) on delete cascade,
  cheque_id          uuid not null references public.cheques(id) on delete cascade,
  recipient_user_id  uuid references auth.users(id) on delete cascade,
  recipient_role     text not null check (recipient_role in ('manager','caissier','saas_admin')),
  event_type         text not null,
  event_key          text not null unique,
  title              text not null,
  body               text not null,
  severity           text not null default 'info' check (severity in ('info','warning','critical','success')),
  status             text not null default 'pending' check (status in ('pending','read')),
  read_at            timestamptz,
  meta               jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);
comment on table public.cheque_notifications is 'Notifications internes chèques (manager/caisse). Idempotentes par event_key.';
create index if not exists cheque_notifications_cheque_idx on public.cheque_notifications (cheque_id, created_at desc);
create index if not exists cheque_notifications_recipient_idx on public.cheque_notifications (recipient_user_id, status, created_at desc);

alter table public.cheque_notifications enable row level security;
drop policy if exists cheque_notifications_insert on public.cheque_notifications;
create policy cheque_notifications_insert on public.cheque_notifications
  for insert with check (establishment_id = public.current_establishment_id());
drop policy if exists cheque_notifications_select on public.cheque_notifications;
create policy cheque_notifications_select on public.cheque_notifications
  for select using (establishment_id = public.current_establishment_id()
                    and (recipient_user_id = auth.uid() or public.is_saas_admin()));
drop policy if exists cheque_notifications_update on public.cheque_notifications;
create policy cheque_notifications_update on public.cheque_notifications
  for update using (establishment_id = public.current_establishment_id() and recipient_user_id = auth.uid())
  with check (establishment_id = public.current_establishment_id() and recipient_user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 4. Table `cheque_events` — historique horodaté (statuts, délais, validations,
--    messages). Traçabilité comptable.
-- ---------------------------------------------------------------------
create table if not exists public.cheque_events (
  id                      uuid primary key default uuid_generate_v4(),
  establishment_id        uuid not null references public.establishments(id) on delete cascade,
  cheque_id               uuid not null references public.cheques(id) on delete cascade,
  actor_id                uuid references auth.users(id) on delete set null,
  kind                    text not null check (kind in ('status_change','delay_change','message','note','validation')),
  old_status              text,
  new_status              text,
  old_delay_days          integer,
  new_delay_days          integer,
  old_effective_due_date  date,
  new_effective_due_date  date,
  motif                   text,
  message_id              uuid,
  meta                    jsonb not null default '{}'::jsonb,
  created_at              timestamptz not null default now()
);
comment on table public.cheque_events is 'Historique horodaté des chèques : changements de statut, délais manuels, validations et messages.';
create index if not exists cheque_events_cheque_idx on public.cheque_events (cheque_id, created_at desc);
create index if not exists cheque_events_establishment_idx on public.cheque_events (establishment_id, created_at desc);

alter table public.cheque_events enable row level security;
drop policy if exists cheque_events_insert on public.cheque_events;
create policy cheque_events_insert on public.cheque_events
  for insert with check (establishment_id = public.current_establishment_id());
drop policy if exists cheque_events_select on public.cheque_events;
create policy cheque_events_select on public.cheque_events
  for select using (establishment_id = public.current_establishment_id());

-- ---------------------------------------------------------------------
-- 5. Fonction `cheques_echeances_proches` — version STAGING (échéance effective
--    = coalesce(effective_due_date, due_date), niveaux J-7/J-5/J-3/J-1/J0/retard).
--    Remplace la version 0019 (CREATE OR REPLACE, signature inchangée).
-- ---------------------------------------------------------------------
create or replace function public.cheques_echeances_proches()
returns table(
  cheque_id uuid, bank text, number text, beneficiary text, amount numeric,
  due_date date, jours_restants integer, urgence text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.bank, c.number, c.beneficiary, c.amount,
         coalesce(c.effective_due_date, c.due_date) as due_date,
         (coalesce(c.effective_due_date, c.due_date) - current_date) as jours_restants,
         case
           when coalesce(c.effective_due_date, c.due_date) < current_date then 'EN RETARD'
           when coalesce(c.effective_due_date, c.due_date) <= current_date then 'J0'
           when coalesce(c.effective_due_date, c.due_date) <= current_date + 1 then 'J-1'
           when coalesce(c.effective_due_date, c.due_date) <= current_date + 3 then 'J-3'
           when coalesce(c.effective_due_date, c.due_date) <= current_date + 5 then 'J-5'
           when coalesce(c.effective_due_date, c.due_date) <= current_date + 7 then 'J-7'
           else 'OK'
         end as urgence
    from public.cheques c
   where c.establishment_id = public.current_establishment_id()
     and c.status in ('en_attente', 'recu', 'a_deposer')
     and coalesce(c.effective_due_date, c.due_date) is not null
     and coalesce(c.effective_due_date, c.due_date) <= current_date + 7
   order by coalesce(c.effective_due_date, c.due_date) asc;
$$;

-- ---------------------------------------------------------------------
-- 6. Fonction `generate_cheque_reminders` — génère les rappels d'échéance
--    (retard / jour J / J-1 / J-5) dans `cheque_notifications`, idempotents
--    par event_key. Source réelle relevée en Staging.
-- ---------------------------------------------------------------------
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
     where c.status in ('en_attente','recu','a_deposer','depose')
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

-- ---------------------------------------------------------------------
-- 7. Fonction `guard_cheque_sensitive_update` + trigger : les transitions vers
--    les statuts sensibles (encaisse, rejete, annule) sont réservées aux
--    manager / saas_admin (ou service_role serveur). Anti-fuite inter-établissement.
-- ---------------------------------------------------------------------
create or replace function public.guard_cheque_sensitive_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_jwt_role text;
begin
  if new.establishment_id is distinct from old.establishment_id then
    raise exception 'Modification establishment_id interdite sur cheques';
  end if;

  if not (new.status is distinct from old.status and new.status in ('encaisse', 'rejete', 'annule')) then
    return new;
  end if;

  v_jwt_role := coalesce(
    current_setting('request.jwt.claim.role', true),
    (auth.jwt() ->> 'role'),
    ''
  );
  if v_jwt_role = 'service_role' then
    return new;
  end if;

  select role::text into v_role
  from public.profiles
  where id = auth.uid();

  if coalesce(v_role, '') in ('manager', 'saas_admin') then
    return new;
  end if;

  raise exception 'Action non autorisée: rôle % ne peut pas passer un chèque en statut %', coalesce(v_role, 'absent'), new.status;
end;
$$;

drop trigger if exists trg_guard_cheque_sensitive_update on public.cheques;
create trigger trg_guard_cheque_sensitive_update
  before update on public.cheques
  for each row execute function public.guard_cheque_sensitive_update();

-- ---------------------------------------------------------------------
-- 8. Grants (cohérents avec 0019 et les tables Staging).
-- ---------------------------------------------------------------------
grant select, insert, update, delete on public.cheques            to authenticated;
grant select, insert, update, delete on public.cheque_messages    to authenticated;
grant select, insert, update        on public.cheque_notifications to authenticated;
grant select, insert                on public.cheque_events        to authenticated;
grant execute on function public.cheques_echeances_proches()      to authenticated;
grant execute on function public.generate_cheque_reminders(uuid)  to authenticated;

commit;
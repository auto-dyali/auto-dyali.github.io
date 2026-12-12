-- =====================================================================
-- AUTO DYALI — ROLLBACK 0046 (ÉCRITURE — GO EXPLICITE REQUIS)
--
-- ATTENTION : ce rollback retire les trois RPC de cycle de vie. Il ne
-- restaure pas les versions antérieures :
--   • Production : elles étaient présentes mais cassées (updated_at absent) ;
--   • Staging    : réactivation/expiration étaient absentes.
-- Après rollback, « Renouveler / Réactiver / Expirer » ne fonctionne plus.
-- =====================================================================
begin;

drop function if exists public.admin_renew_subscription(uuid, integer);
drop function if exists public.admin_reactivate_subscription(uuid);
drop function if exists public.admin_expire_subscription(uuid);

drop trigger if exists subscriptions_touch_updated_at on public.subscriptions;
drop function if exists public.subscriptions_touch_updated_at();

alter table public.subscriptions drop column if exists updated_at;

commit;

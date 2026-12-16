-- ROLLBACK CHANTIER 2 INTERVENTIONS (DANGEROUS if data exists)
-- EXECUTE ONLY ON EXPLICIT DECISION. Does NOT touch sales/payments/stock/products.
-- Review existing intervention rows before running.

begin;

drop function if exists public.pos_checkout_intervention(uuid,text,jsonb);
drop function if exists public.intervention_get_checkout_payload(uuid);
drop function if exists public.intervention_submit_to_cashier(uuid);
drop function if exists public.intervention_cancel(uuid,text);
drop function if exists public.intervention_timer_finish(uuid);
drop function if exists public.intervention_timer_resume(uuid);
drop function if exists public.intervention_timer_pause(uuid);
drop function if exists public.intervention_timer_start(uuid);
drop function if exists public.intervention_set_labor(uuid,text,numeric,numeric);
drop function if exists public.intervention_remove_item(uuid);
drop function if exists public.intervention_update_item(uuid,numeric);
drop function if exists public.intervention_add_item(uuid,uuid,numeric);
drop function if exists public.intervention_update(uuid,uuid,uuid,text,text);
drop function if exists public.intervention_create(uuid,uuid,text,text);
drop function if exists public._intervention_recalc(uuid);
drop function if exists public._intervention_actor_context();

drop table if exists public.intervention_time_events;
drop table if exists public.intervention_items;
drop table if exists public.intervention_daily_counters;
-- interventions last (FK from sales none; sale_id refs sales but sales not dropped)
drop table if exists public.interventions;
drop function if exists public._interventions_touch_updated_at();

commit;

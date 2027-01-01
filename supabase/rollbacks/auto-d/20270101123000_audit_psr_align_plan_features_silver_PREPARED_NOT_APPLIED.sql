-- AUTO DYALI — Rollback de 20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED.sql
-- Restaure les 6 clés SILVER telles qu'observées en Production avant migration
-- (toutes à true le 2027-01-01, à n'utiliser qu'avec GO explicite).
update public.plan_features
   set enabled = true
 where plan_code = 'silver'
   and feature_key in ('advanced_suppliers', 'ai', 'analytics', 'automation', 'multisite', 'whatsapp');

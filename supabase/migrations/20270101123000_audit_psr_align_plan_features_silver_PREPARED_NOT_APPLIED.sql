-- AUTO DYALI — Audit PSR — Alignement plan_features SILVER Production
-- ===========================================================================
-- Constat (lecture seule) : en Production, le forfait SILVER active 29
-- fonctionnalités, dont 6 absentes de la matrice de référence (seed 0009 /
-- Staging = 23) : advanced_suppliers, ai, analytics, automation, multisite,
-- whatsapp.
-- Conséquence PSR (abonnement SILVER) : accès indûment exposé à l'IA et à
-- 5 modules non contractualisés. 0104 n'aligne que silver.ai.
--
-- Correction proposée : désactiver ces 6 clés pour SILVER uniquement en
-- Production, sans toucher aux autres forfaits ni à Staging (déjà conforme).
-- PRÉPARÉE — NON APPLIQUÉE en Production (GO explicite requis).
-- ===========================================================================
update public.plan_features
   set enabled = false
 where plan_code = 'silver'
   and feature_key in ('advanced_suppliers', 'ai', 'analytics', 'automation', 'multisite', 'whatsapp')
   and enabled = true;

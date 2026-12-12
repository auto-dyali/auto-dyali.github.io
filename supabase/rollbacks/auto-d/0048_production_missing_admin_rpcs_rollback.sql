-- =====================================================================
-- AUTO DYALI — ROLLBACK 0048 (ÉCRITURE — GO EXPLICITE REQUIS)
--
-- ATTENTION : ce rollback retire les trois RPC admin. La fiche abonné,
-- l'édition d'établissement et l'écran permissions redeviennent
-- inopérants en Production (état antérieur au 12/12/2026). À n'utiliser
-- qu'en cas d'incident avéré causé par l'une de ces fonctions.
-- =====================================================================
begin;

drop function if exists public.admin_get_abonne_details(uuid);
drop function if exists public.admin_set_permissions(uuid, user_role, jsonb);
drop function if exists public.admin_update_establishment(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text);

commit;

-- =====================================================================
-- AUTO DYALI — ROLLBACK 0047 (ÉCRITURE — GO EXPLICITE REQUIS)
--
-- ATTENTION : ce rollback DÉTRUIT le registre d'occupation (données
-- chiffrées uniquement, aucun fichier physique n'est touché). À n'utiliser
-- qu'après sauvegarde de `establishment_storage_files`.
-- =====================================================================
begin;

drop function if exists public.establishment_storage_status(uuid);
drop function if exists public.establishment_storage_used_bytes(uuid);
drop function if exists public.retire_establishment_storage_file(text, text);
drop function if exists public.register_establishment_storage_file(uuid, text, text, text, bigint);

drop table if exists public.establishment_storage_files;

commit;

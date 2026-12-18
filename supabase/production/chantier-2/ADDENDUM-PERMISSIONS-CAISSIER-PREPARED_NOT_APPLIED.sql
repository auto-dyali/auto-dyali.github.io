-- ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — HORS PAQUET C2 — NE JAMAIS EXÉCUTER SANS GO FINAL SÉPARÉ.
--
-- Objet : accorder au rôle `caissier` la permission `pos` (can_view,
-- can_create, can_edit) sur UN établissement explicitement choisi, afin que
-- l'encaissement d'une intervention AUTO POS (RPC
-- `pos_checkout_intervention`) fonctionne réellement pour un caissier.
--
-- ⚠ Ce fichier n'est PAS dans `SHA256SUMS.txt` et n'est JAMAIS appelé par
--   `c2-prod-apply.sh`. Il relève d'une décision et d'une fenêtre séparées.
--
-- Prérequis :
--   • paquet C2 appliqué (notamment 0070 : valeur d'enum `caissier` présente) ;
--   • établissement cible existant, actif, vérifié ;
--   • décision métier tracée sur les établissements concernés (le script
--     n'active qu'UN établissement par exécution, jamais tous par défaut) ;
--   • compte(s) caissier éventuels créés par un canal séparé (hors de ce SQL).
--
-- Idempotent : ON CONFLICT (establishment_id, role, module) DO UPDATE.
-- Non destructif : aucune suppression, aucun autre rôle/module touché.
--
-- Usage (opérateur habilité, mot de passe via ~/.pgpass, jamais affiché) :
--   PGPASSWORD non utilisé ; `~/.pgpass` fournit l'entrée
--   `...:postgres.nxmsqqoflskfajqrqddw:...`
--   psql --host=... --port=5432 --dbname=postgres \
--        --username=postgres.nxmsqqoflskfajqrqddw --no-password \
--        --set=ON_ERROR_STOP=1 \
--        -v establishment_id='<UUID_ÉTABLISSEMENT>' \
--        -f supabase/production/chantier-2/ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql
--
-- Rollback (si décision explicite uniquement) : supprimer la ligne
-- `(establishment_id, 'caissier', 'pos')` créée par cet addendum, après
-- vérification qu'aucun autre usage ne dépend d'elle. Aucun rollback
-- automatique n'est fourni.

\if :{?establishment_id}
\else
\warn 'REFUS : variable psql establishment_id manquante (-v establishment_id=<uuid>).'
select cast('establishment_id_required' as uuid);
\endif

begin;

select set_config('c2.establishment_id', :'establishment_id', true);

do $$
declare
  v_estab uuid := nullif(current_setting('c2.establishment_id', true), '')::uuid;
begin
  if v_estab is null then
    raise exception 'establishment_id_required';
  end if;
  if not exists (
    select 1 from public.establishments
    where id = v_estab and is_active = true
  ) then
    raise exception 'establishment_not_found_or_inactive';
  end if;
  if not exists (
    select 1
    from pg_enum e join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'user_role'
      and e.enumlabel = 'caissier'
  ) then
    raise exception 'caissier_enum_missing_apply_0070_first';
  end if;
end $$;

insert into public.permissions (
  establishment_id, role, module, can_view, can_create, can_edit, can_delete
)
values (
  current_setting('c2.establishment_id')::uuid,
  'caissier'::public.user_role,
  'pos',
  true, true, true, false
)
on conflict (establishment_id, role, module) do update
  set can_view = true,
      can_create = true,
      can_edit = true,
      can_delete = false;

commit;

select 'ADDENDUM_CAISSIER_POS|' || establishment_id::text || '|' ||
       can_view::text || '|' || can_create::text || '|' ||
       can_edit::text || '|' || can_delete::text as resultat
from public.permissions
where establishment_id = :'establishment_id'::uuid
  and role = 'caissier'::public.user_role
  and module = 'pos';

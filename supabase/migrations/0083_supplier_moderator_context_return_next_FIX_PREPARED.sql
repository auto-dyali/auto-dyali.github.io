-- ACHATS PRO — 0083 : correctif _supplier_moderator_context (retour de ligne)
-- La version 0079 déclarait "returns table(...)" et assignait out_uid /
-- out_establishment_id mais n'émettait jamais la ligne (aucun RETURN NEXT).
-- Résultat : la fonction retournait 0 ligne, l'appelant la lisait en NULL,
-- et tous les RPC documentaires (creer_bon_commande, creer_commande_directe,
-- creer_bon_livraison, creer_facture_fournisseur, creer_retour_fournisseur,
-- creer_commande_directe_depuis_bl) levaient "Fournisseur introuvable ou hors
-- établissement." avant tout traitement. Aucun document créé, aucune donnée écrite.
-- Correctif minimal : réémission identique avec RETURN NEXT final.
-- Aucune modification de données. Idempotent (create or replace).
create or replace function public._supplier_moderator_context()
returns table(out_uid uuid, out_establishment_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : action réservée au Manager.';
  end if;
  if v_profile.establishment_id is null then
    raise exception 'Établissement introuvable pour le profil.';
  end if;
  out_uid := v_uid;
  out_establishment_id := v_profile.establishment_id;
  return next;
end;
$$;

revoke all on function public._supplier_moderator_context() from public;
revoke execute on function public._supplier_moderator_context() from anon;
revoke execute on function public._supplier_moderator_context() from authenticated;

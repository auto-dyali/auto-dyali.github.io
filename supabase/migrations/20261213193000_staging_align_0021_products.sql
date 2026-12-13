-- AUTO DYALI — alignement STAGING avec la migration 0021 (non destructif).
--
-- Constat réel (lecture seule, Staging yocufscgninxiihwiepa) :
--   • products ne contient PAS oem_ref ;
--   • products.category accepte encore les 5 valeurs de 0001 seulement ;
--   • brand, manufacturer_ref et image_url existent déjà ;
--   • aucune ligne 0021/0022 dans supabase_migrations.schema_migrations.
--
-- La migration 0021_mini_pos.sql est bien celle qui introduit oem_ref (ligne 14)
-- et étend products.category aux 22 valeurs (lignes 33-47). Ce fichier rejoue
-- UNIQUEMENT ces effets manquants, sans toucher aux données.
--
-- Impact : colonne text NULLable ajoutée ; contrainte remplacée par un
-- sur-ensemble incluant les 5 anciennes valeurs (aucune ligne existante
-- n'est invalidate) ; aucune donnée, aucun prix, aucun stock modifié.

alter table public.products add column if not exists brand text;
alter table public.products add column if not exists manufacturer_ref text;
alter table public.products add column if not exists oem_ref text;
alter table public.products add column if not exists image_url text;

comment on column public.products.oem_ref is 'Référence OEM constructeur (migration 0021).';

alter table public.products drop constraint if exists products_category_check;
alter table public.products add constraint products_category_check check (category in (
  'piece', 'accessoire', 'lubrifiant', 'merchandise', 'autrep', 'pneumatique',
  'filtre', 'moteur', 'freinage', 'embrayage', 'suspension', 'electricite',
  'batterie', 'refroidissement', 'climatisation', 'jantes', 'carrosserie',
  'eclairage', 'injection', 'outillage', 'main_oeuvre', 'autres'
));

-- Retour arrière : la contrainte peut être restaurée à son état initial
-- (5 valeurs) ; la colonne oem_ref peut être supprimée si elle est vide.
-- alter table public.products drop column if exists oem_ref;
-- alter table public.products drop constraint if exists products_category_check;
-- alter table public.products add constraint products_category_check check (category in
--   ('piece','accessoire','lubrifiant','merchandise','autrep'));

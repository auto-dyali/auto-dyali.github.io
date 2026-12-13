-- AUTO DYALI — migration PRÉPARÉE, NON APPLIQUÉE.
-- Objet : persister l'emplacement et la description des produits du STOCK.
--
-- Nécessité démontrée : le formulaire STOCK propose ces deux champs mais
-- `public.products` ne contient aucune colonne correspondante (vérifié sur le
-- schéma et sur la base Staging : "column products.location does not exist",
-- "column products.description does not exist"). Aucune autre table existante
-- ne stocke ces informations produit (les `notes` présentes ailleurs
-- appartiennent à clients, work_orders, etc.).
--
-- Impact :
--   • deux colonnes text NULLables, sans valeur par défaut ;
--   • aucune donnée existante n'est modifiée ni backfillée ;
--   • aucune contrainte, index, politique RLS ou grant supplémentaire ;
--   • les 22 catégories de `products.category`, les prix, le stock et les
--     mouvements ne sont pas touchés ;
--   • le code POS/STOCK continue de fonctionner si la migration n'est pas
--     appliquée : les deux champs sont alors ignorés avec un avertissement.
--
-- Ordre confirmé : appliquer APRÈS 20261213193000_staging_align_0021_products.
-- Application : uniquement après GO explicite, puis relecture du schéma.

alter table public.products add column if not exists location text;
alter table public.products add column if not exists description text;

comment on column public.products.location is
  'Emplacement physique du produit (rayon, étagère) — renseigné uniquement si réel.';
comment on column public.products.description is
  'Description commerciale du produit — renseignée uniquement si réelle.';

-- Retour arrière (non appliqué) :
-- alter table public.products drop column if exists description;
-- alter table public.products drop column if exists location;

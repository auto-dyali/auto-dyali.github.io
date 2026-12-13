-- Retour arrière — emplacement / description (STAGING).
-- Le code POS/STOCK ignore ces champs si les colonnes sont absentes.

alter table public.products drop column if exists description;
alter table public.products drop column if exists location;

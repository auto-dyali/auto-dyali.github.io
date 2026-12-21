-- 0082_supplier_documents_archivage_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: archivage logique des documents fournisseur (aucune suppression
-- physique — décision métier 1.D / section 3).
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
--
-- Dépend de : 0060 (supplier_documents).
--
-- Principe :
--   - Un document « supprimé » est ARCHIVÉ : masqué des documents actifs,
--     jamais effacé (ligne conservée, fichier conservé dans le bucket privé) ;
--   - Auteur (archive_par), date (archive_le) et motif (archive_motif) conservés ;
--   - Consultation des archivés possible selon permissions (RLS tenant inchangée) ;
--   - Remplacement par un nouveau document : l'ancien est archivé avec le motif
--     « Remplacé par … », le nouveau est ajouté — aucun lien perdu ;
--   - Aucun DELETE accordé au-delà de la RLS existante : la traçabilité
--     comptable et documentaire n'est jamais compromise.

begin;

alter table public.supplier_documents
  add column if not exists archive_le timestamptz;

alter table public.supplier_documents
  add column if not exists archive_par uuid references auth.users(id) on delete set null;

alter table public.supplier_documents
  add column if not exists archive_motif text;

create index if not exists supplier_documents_archive_idx
  on public.supplier_documents(establishment_id, archive_le);

comment on column public.supplier_documents.archive_le is
  'Date d''archivage (retrait logique). NULL = document actif. Jamais de purge automatique.';

commit;

-- Rollback manuel (si besoin) :
-- begin;
-- drop index if exists public.supplier_documents_archive_idx;
-- alter table public.supplier_documents drop column if exists archive_le;
-- alter table public.supplier_documents drop column if exists archive_par;
-- alter table public.supplier_documents drop column if exists archive_motif;
-- commit;

-- AUTO DYALI — Diagnostic CRÉDITS CLIENTS (02) — COMPARAISON DES SOLDES.
--
-- Objectif : comparer, CLIENT PAR CLIENT, trois visions du crédit :
--   1. `clients.balance_due`            (solde affiché sur la fiche) ;
--   2. la somme des restes des ventes non soldées (`open` / `partial`) ;
--   3. la répartition de ces restes par véhicule, et les ventes SANS véhicule.
--
-- But métier : détecter toute divergence (double comptage, solde obsolète,
-- dette attribuée à un véhicule à tort) AVANT correction.
--
-- ⚠ Ce script est strictement en LECTURE SEULE. Aucun UPDATE / INSERT /
--   DELETE / DDL. Aucune donnée n'est modifiée.
--
-- Exécution : SQL Editor Supabase (ou psql), projet cible.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 02_compare_client_balances.sql

\echo '=== 1. Solde fiche client vs somme des ventes non soldées (par client) ==='

-- Une ligne par client. `ecart` ≠ 0 signifie que la fiche client et les ventes
-- ne racontent pas la même histoire (solde à resynchroniser).
select
  c.id                                              as client_id,
  c.full_name                                       as client,
  c.code                                            as code,
  c.balance_due                                     as solde_fiche,
  coalesce(v.reste_ventes, 0)                       as reste_ventes,
  coalesce(v.nb_ventes, 0)                          as nb_ventes_non_soldees,
  c.balance_due - coalesce(v.reste_ventes, 0)       as ecart
from public.clients c
left join (
  select
    s.client_id,
    sum(greatest(s.total - s.paid_total, 0)) as reste_ventes,
    count(*)                                 as nb_ventes
  from public.sales s
  where s.status in ('open', 'partial')
  group by s.client_id
) v on v.client_id = c.id
where c.balance_due > 0 or coalesce(v.reste_ventes, 0) > 0
order by abs(c.balance_due - coalesce(v.reste_ventes, 0)) desc, c.full_name;

\echo '=== 2. Clients en divergence (solde fiche ≠ ventes) ==='

-- Sous-ensemble du §1 : uniquement les clients avec un écart > 1 centime.
select
  c.id                                              as client_id,
  c.full_name                                       as client,
  c.balance_due                                     as solde_fiche,
  coalesce(v.reste_ventes, 0)                       as reste_ventes,
  c.balance_due - coalesce(v.reste_ventes, 0)       as ecart
from public.clients c
join (
  select s.client_id, sum(greatest(s.total - s.paid_total, 0)) as reste_ventes
  from public.sales s
  where s.status in ('open', 'partial')
  group by s.client_id
) v on v.client_id = c.id
where abs(c.balance_due - v.reste_ventes) > 0.01
order by abs(c.balance_due - v.reste_ventes) desc;

\echo '=== 3. Soldes regroupés par véhicule (à l''intérieur de chaque client) ==='

-- Répartition du crédit par véhicule. Permet de vérifier qu'aucune dette n'est
-- attribuée à un véhicule qui ne la porte pas, et d'identifier les ventes
-- rattachées à un véhicule précis.
select
  c.full_name                                       as client,
  v.plate                                           as immatriculation,
  v.brand || ' ' || v.model                         as vehicule,
  count(s.id)                                       as nb_ventes_non_soldees,
  coalesce(sum(s.total), 0)                         as total_ventes,
  coalesce(sum(s.paid_total), 0)                    as total_paye,
  coalesce(sum(greatest(s.total - s.paid_total, 0)), 0) as credit_restant
from public.sales s
join public.clients  c on c.id = s.client_id
join public.vehicles v on v.id = s.vehicle_id
where s.status in ('open', 'partial')
group by c.full_name, v.plate, v.brand, v.model
order by credit_restant desc;

\echo '=== 4. Ventes non soldées SANS véhicule associé ==='

-- Ces ventes ne doivent JAMAIS être réparties sur un véhicule : elles forment
-- la rubrique « Ventes sans véhicule associé » de la Gestion Clients.
select
  c.full_name                                       as client,
  s.reference,
  s.status,
  s.total,
  s.paid_total,
  greatest(s.total - s.paid_total, 0)               as reste_du,
  s.created_at
from public.sales s
left join public.clients c on c.id = s.client_id
where s.status in ('open', 'partial')
  and s.vehicle_id is null
order by c.full_name, s.created_at desc;

\echo '=== 5. Synthèse globale (contrôle du total créances) ==='

select
  (select coalesce(sum(balance_due), 0) from public.clients)                       as total_solde_fiches,
  (select coalesce(sum(greatest(total - paid_total, 0)), 0)
     from public.sales where status in ('open', 'partial'))                        as total_reste_ventes;

\echo '=== Fin de la comparaison des soldes (lecture seule) ==='
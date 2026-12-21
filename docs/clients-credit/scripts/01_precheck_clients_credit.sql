-- AUTO DYALI — Diagnostic CRÉDITS CLIENTS (01) — PRÉ-CONTRÔLE LECTURE SEULE.
--
-- Objectif : inspecter l'état réel des clients, véhicules, ventes, paiements
-- et chèques AVANT toute migration ou correction de solde.
--
-- ⚠ Ce script est strictement en LECTURE SEULE. Il ne fait AUCUN UPDATE,
--   INSERT, DELETE ni DDL. Aucune donnée n'est modifiée.
--
-- Exécution : SQL Editor Supabase (ou psql), projet cible.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 01_precheck_clients_credit.sql

\echo '=== A. Volumétrie clients et véhicules ==='

-- A.1 Nombre total de clients et de clients avec un crédit.
select
  count(*)                                          as total_clients,
  count(*) filter (where balance_due > 0)           as clients_avec_credit,
  coalesce(sum(balance_due), 0)                     as total_credits_fiche
from public.clients;

-- A.2 Répartition de la flotte par client (clients les plus floqués d'abord).
select
  c.id                as client_id,
  c.full_name         as client,
  c.code              as code,
  count(v.id)         as nombre_vehicules
from public.clients c
left join public.vehicles v on v.client_id = c.id
group by c.id, c.full_name, c.code
order by nombre_vehicules desc, c.full_name;

\echo '=== B. Ventes ouvertes et partiellement payées ==='

-- B.1 Détail des ventes non soldées (source de vérité du crédit).
select
  s.id,
  s.reference,
  s.client_id,
  cl.full_name                                        as client,
  s.vehicle_id,
  v.plate                                             as immatriculation,
  s.status,
  s.total,
  s.paid_total,
  greatest(s.total - s.paid_total, 0)                 as reste_du,
  s.created_at
from public.sales s
left join public.clients  cl on cl.id = s.client_id
left join public.vehicles v  on v.id  = s.vehicle_id
where s.status in ('open', 'partial')
order by s.created_at desc;

-- B.2 Nombre de ventes non soldées par statut.
select status, count(*) as nb_ventes, coalesce(sum(greatest(total - paid_total, 0)), 0) as reste_total
from public.sales
where status in ('open', 'partial')
group by status;

\echo '=== C. Répartition des crédits par client et par véhicule ==='

-- C.1 Crédits par client × véhicule (NULL = ventes sans véhicule associé).
select
  s.client_id,
  cl.full_name                                        as client,
  s.vehicle_id,
  v.plate                                             as immatriculation,
  count(*)                                            as nombre_ventes,
  sum(s.total)                                        as total_ventes,
  sum(s.paid_total)                                   as total_paye,
  sum(greatest(s.total - s.paid_total, 0))            as credit_restant
from public.sales s
left join public.clients  cl on cl.id = s.client_id
left join public.vehicles v  on v.id  = s.vehicle_id
where s.status in ('open', 'partial')
group by s.client_id, cl.full_name, s.vehicle_id, v.plate
order by credit_restant desc nulls last;

-- C.2 Ventes non soldées SANS véhicule associé (rubrique distincte).
select
  s.id, s.reference, s.client_id, cl.full_name as client,
  s.status, s.total, s.paid_total,
  greatest(s.total - s.paid_total, 0) as reste_du,
  s.created_at
from public.sales s
left join public.clients cl on cl.id = s.client_id
where s.status in ('open', 'partial')
  and s.vehicle_id is null
order by s.created_at desc;

\echo '=== D. Contrôle des paiements enregistrés ==='

-- D.1 Paiements par vente : nombre et somme (à comparer avec paid_total).
select
  p.sale_id,
  s.reference,
  count(*)        as nombre_paiements,
  sum(p.amount)   as montant_paye,
  s.paid_total,
  s.total,
  s.status,
  (sum(p.amount) - s.paid_total) as ecart_paiements_vs_paid_total
from public.payments p
join public.sales s on s.id = p.sale_id
group by p.sale_id, s.reference, s.paid_total, s.total, s.status
order by nombre_paiements desc, ecart_paiements_vs_paid_total desc;

-- D.2 Paiements différés (chèques) : un chèque en_attente n'est pas encaissé.
select
  p.sale_id,
  s.reference,
  p.method,
  count(*)        as nb,
  sum(p.amount)   as montant
from public.payments p
join public.sales s on s.id = p.sale_id
where p.method = 'cheque'
group by p.sale_id, s.reference, p.method;

-- D.3 Chèques du module chèques par statut (en_attente ≠ encaissé).
select status, count(*) as nb, coalesce(sum(amount), 0) as montant
from public.cheques
group by status
order by status;

\echo '=== E. Cohérence balance_due fiche client vs ventes non soldées ==='

-- E.1 Écart entre clients.balance_due et la somme des restes open/partial.
--     (détail complet dans 02_compare_client_balances.sql)
select
  c.id, c.full_name, c.code,
  c.balance_due                       as solde_fiche,
  coalesce(reste.reste_ventes, 0)     as reste_ventes,
  c.balance_due - coalesce(reste.reste_ventes, 0) as ecart
from public.clients c
left join (
  select s.client_id, sum(greatest(s.total - s.paid_total, 0)) as reste_ventes
  from public.sales s
  where s.status in ('open', 'partial')
  group by s.client_id
) reste on reste.client_id = c.id
where abs(c.balance_due - coalesce(reste.reste_ventes, 0)) > 0.01
order by abs(c.balance_due - coalesce(reste.reste_ventes, 0)) desc;

\echo '=== Fin du pré-contrôle (lecture seule) ==='
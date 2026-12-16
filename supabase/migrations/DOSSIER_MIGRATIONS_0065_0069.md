# DOSSIER — Migrations Chantier 2 (0065 à 0069)

Chaque migration nécessite un **GO individuel explicite** avant application en Production.
Aucun `supabase db push`. Aucune application groupée sans GO séparé par fichier.

---

## 0067 — Permissions SELECT sur public.permissions (PRIORITAIRE)

**Fichier :** `supabase/migrations/0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql`
**SHA256 :** `42b13464ffda389693f46abb3bd3d0109c6790059ae25ded0bf0b59764de7168`
**Dépendances :** 0061 (tables interventions, politiques RLS référençant public.permissions)
**Ordre :** Appliquer en premier (bloque les politiques RLS en PROD)

**SQL complet :**
```sql
BEGIN;
GRANT SELECT ON TABLE public.permissions TO authenticated;
COMMIT;
```

**Risque :** Faible. Seul un privilège SELECT minimal est ajouté à `authenticated`. La RLS reste active (policy `permissions_tenant_select` : `establishment_id = current_establishment_id() OR is_saas_admin()`). Aucun `GRANT ALL`, aucune désactivation de RLS.

**Précondition PROD :** `authenticated` manque `SELECT` sur `public.permissions` (confirmé par lecture seule). Les politiques `interventions_select` / `intervention_items_select` (0061) font `select ... from public.permissions` → erreur `permission denied for table permissions`.

**Rollback :** `REVOKE SELECT ON TABLE public.permissions FROM authenticated;`

**Precheck :** vérifier que `authenticated` n'a pas déjà SELECT sur `public.permissions`.
**Postcheck :** vérifier que `authenticated` a SELECT sur `public.permissions`.

---

## 0065 — Workflow Manager (validation / refus)

**Fichier :** `supabase/migrations/0065_intervention_manager_workflow_PREPARED_NOT_APPLIED.sql`
**SHA256 :** `74b9e3a97d158623848759fbb5d888f5a7f3bc207dc5240b6e1adbfdc0fef52d`
**Dépendances :** 0061, 0062, 0064
**Ordre :** Après 0067, avant ou après 0066/0068/0069 (indépendant)

**RPC ajoutées :** `intervention_manager_validate(uuid)`, `intervention_manager_refuse(uuid, text)`
**Statuts ajoutés :** `soumise_manager`, `validee`, `refusee`
**Événements ajoutés :** `manager_validate`, `manager_refuse`

**Risque :** Moyen. Modifie la contrainte de statut de `interventions` et de `event_type` de `intervention_time_events`. Remplace `intervention_submit_to_cashier` (terminee → soumise_manager au lieu de directe à_encaisser). Les interventions existantes en statuts anciens sont préservées.

**Précondition :** Aucune intervention en statut `soumise_manager`/`validee`/`refusee` avant rollback éventuel.
**Rollback :** Restaurer l'ancienne contrainte de statut et l'ancienne `intervention_submit_to_cashier` uniquement si aucune ligne n'utilise les nouveaux statuts.

**Precheck :** `select count(*) from public.interventions where status in ('soumise_manager','validee','refusee')` doit être 0 avant rollback.
**Postcheck :** fonctions `intervention_manager_validate` / `intervention_manager_refuse` présentes et exécutables par `authenticated`.

---

## 0066 — Contrôles serveur du stock

**Fichier :** `supabase/migrations/0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql`
**SHA256 :** `4a1ff2cc8c85b831fb66548a97bab0ae2445ed1ecf2de24bf0e2aea4b8cd7830`
**Dépendances :** 0061
**Ordre :** Indépendant, après 0067

**Modification :** `intervention_add_item` et `intervention_update_item` ajoutent une vérification `coalesce(v_p.stock,0) < p_quantity` → exception `insufficient_stock`.

**Risque :** Faible. Ajoute une garde serveur sur la quantité. Ne décrémente pas le stock (le décrément reste au checkout POS via `pos_checkout_intervention`).

**Rollback :** Restaurer les versions précédentes des deux fonctions (sans le check stock).

**Precheck / Postcheck :** vérifier que les fonctions existent et lèvent `insufficient_stock` quand quantité > stock.

---

## 0068 — Fiche structurée (clients / véhicules / interventions)

**Fichier :** `supabase/migrations/0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql`
**SHA256 :** `394b56610d5317a44c3a5a457f275795595607e0ee4c32279944ddfb5ab9b278`
**Dépendances :** 0061
**Ordre :** Après 0067

**Modifications (additives uniquement, `ADD COLUMN IF NOT EXISTS`) :**
- `clients` : `client_type`, `first_name`, `last_name`, `phone_secondary`, `company_name`, `ice`
- `vehicles` : `version`, `color`, `gearbox`, `vehicle_type`, `notes`
- `interventions` : `arrival_at`, `mileage_km`, `fuel_level`, `customer_complaint`, `symptoms`, `employee_observations`, `diagnosis_text`, `requested_work`, `performed_work`, `vehicle_condition_notes`, `accessories_notes`, `body_damage_notes`, `intervention_category`
- Index : `idx_clients_estab_phone`, `idx_clients_estab_full_name`, `idx_vehicles_estab_plate_norm`, `uq_vehicles_estab_plate_norm` (unicité plaque normalisée par établissement)
- Fonction `_normalize_plate(text)`
- RPC `intervention_create` / `intervention_update` étendues (16 paramètres, valeurs par défaut, compatibles avec appels à 4 paramètres)

**Risque :** Faible (additive). Aucune colonne supprimée, aucune donnée écrasée.

**Rollback :** `DROP COLUMN IF EXISTS` pour chaque nouvelle colonne, `DROP INDEX IF EXISTS`, restaurer anciennes signatures RPC.

**Data migration associée :** `supabase/migrations/0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql` — extrait ICE et téléphone secondaire depuis `clients.notes`, extrait les champs structurés depuis `interventions.description`. Zéro perte de données (notes conservées).

**Precheck :** `supabase/scripts/precheck-0068.sql`
**Postcheck :** `supabase/scripts/postcheck-0068.sql`

---

## 0069 — Chronométrage multi-tickets

**Fichier :** `supabase/migrations/0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql`
**SHA256 :** `638ee5c1e1b5d7a6d42e334dabc501c94df77b99aa032eddc7f7636b38f693fd`
**Dépendances :** 0061
**Ordre :** Indépendant, après 0067

**Modification :** Remplace `intervention_timer_start` et `intervention_timer_resume`. Supprime le refus `refuse_start` quand une autre intervention du même employé est déjà `en_cours`. Verrou par ticket (`pg_advisory_xact_lock` sur `hashtext(id)`) au lieu de verrou par employé.

**Risque :** Moyen. Change la règle métier "1 seul chrono actif/employé" → "plusieurs chronos simultanés autorisés". Les interventions existantes sont préservées.

**Rollback :** Restaurer les anciennes fonctions `intervention_timer_start` / `intervention_timer_resume` (avec le refus d'intervention active).

**Precheck :** aucune intervention ne doit être bloquée par `refuse_start` en cours (vérifier `intervention_time_events` où `event_type='refuse_start'`).
**Postcheck :** deux interventions du même employé peuvent être `en_cours` simultanément.

---

## Ordre d'application recommandé (après GO individuel de chaque)

1. **0067** (permissions) — prioritaire, débloque les RLS en PROD
2. **0065** (workflow manager)
3. **0066** (contrôles stock serveur)
4. **0068** (fiche structurée) + data migration associée
5. **0069** (multi-timer)

**Interdiction :** Aucun `supabase db push`. Application fichier par fichier avec GO individuel.

---

## Procédure de retour arrière générale

Chaque migration a un script de rollback documenté dans son fichier SQL. Avant tout rollback :
1. Vérifier qu'aucune donnée n'utilise les nouvelles colonnes/statuts/fonctions
2. Exécuter le precheck
3. Appliquer le rollback
4. Exécuter le postcheck

---

## Comptes et permissions (NON modifiés)

Aucun compte réel (Hassan, caissier) ni aucune permission n'a été modifié dans ce dossier. Les modifications de comptes nécessitent une autorisation séparée.

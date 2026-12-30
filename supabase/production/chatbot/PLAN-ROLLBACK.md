# PLAN DE RETOUR ARRIÈRE — CHATBOT IA (PRODUCTION, PR #25)

**État : PLAN PRÉPARÉ — AUCUN ROLLBACK EXÉCUTÉ. PRODUCTION NON MODIFIÉE.**

Ce plan s'applique uniquement **après** une application réelle du paquet
`supabase/production/chatbot/` sur la Production `nxmsqqoflskfajqrqddw`, dans le
périmètre **`chatbot-ai` uniquement** (la migration `20261223120000_chatbot_mega`
et l'Edge `chatbot-ai` ; `chatbot-whatsapp-webhook` n'est **pas** déployé dans
cette phase, aucun secret Meta n'est modifié, aucune activation WhatsApp).

> **Rappel GO** : aucune écriture Production n'est autorisée sans **nouveau GO
> explicite du propriétaire** (le créneau 2026-12-28 09:25–10:25 UTC est expiré).
> Le rollback **fonctionnel** (§2) est non destructif et recommandé en premier
> recours ; le rollback **structurel** (§3) est destructif et soumis à une
> **autorisation séparée**.

## 1. Principes

1. **Rollback fonctionnel d'abord, sans destruction** : la migration est
   strictement additive (5 tables `chatbot_*`, colonnes ajoutées à
   `establishment_whatsapp_config`, RPC dédiées). Désactiver le chatbot suffit
   à neutraliser tout effet visible sans toucher aux données ni aux structures.
2. **Aucun `DROP TABLE`, `DELETE`, `TRUNCATE` ou `DROP COLUMN` automatique.**
   Aucune donnée n'est supprimée sans décision explicite du propriétaire, sauvegarde
   vérifiée et GO distinct.
3. **Ne pas toucher aux objets préexistants** : `cheque_messages`,
   `cheque_notifications`, les rappels de chèques, les abonnements, les plans,
   les permissions, les utilisateurs et les autres modules restent intacts.
4. **Ne pas casser les menus/pages** : le frontend de cette livraison attend les
   tables si le nouveau build est déployé ; un rollback applicatif doit être
   coordonné avec le retour au build frontend précédent si décidé.
5. Consigner systématiquement heure UTC, motif, logs, état avant/après.

## 2. Rollback fonctionnel immédiat (recommandé)

À exécuter avec un opérateur habilité, après décision :

1. **Désactiver le chatbot pour tous les établissements** sans supprimer les
   configs (traçable et réversible) :

   ```sql
   -- Cible PRODUCTION uniquement, après GO. Ne supprime aucune donnée.
   begin;
   insert into public.chatbot_events (establishment_id, event_type, severity, message, details)
   select w.establishment_id, 'config_change', 'warning',
          'Désactivation globale chatbot (rollback fonctionnel)',
          jsonb_build_object('reason', 'rollback')
     from public.establishment_whatsapp_config w
    where w.chatbot_enabled = true;
   update public.establishment_whatsapp_config
      set chatbot_enabled = false;
   update public.chatbot_ai_config
      set enabled = false;
   commit;
   ```

   Les triggers `updated_at` mettent à jour l'horodatage ; les lignes de
   configuration sont conservées pour réactivation ultérieure.

   Les événements restent des métadonnées sans contenu privé.

2. **Retirer les secrets Meta / IA** si nécessaire (Dashboard Supabase ou
   `supabase secrets unset --remote=nxmsqqoflskfajqrqddw ...`) et désactiver
   le callback webhook dans Meta. Sans secrets, le webhook renvoie déjà
   `503 webhook_not_configured` et `chatbot-ai` fait un repli local honnête.
   La fonction `chatbot-ai` reste protégée par JWT ; ne jamais laisser un secret
   dans un log ou un fichier.

3. **Revenir au frontend précédent** si le déploiement frontend est concerné :
   redéployer l'artefact validé antérieur (hors périmètre de ce paquet SQL) et
   vérifier que les pages existantes (`/super-admin/whatsapp`,
   `/super-admin/chatbot`, chatbot flottant) n'affichent plus d'erreur ; la
   console Super Admin tolère déjà l'absence de migration (message honnête),
   mais ne pas laisser un build qui attend le nouveau socle sans le prévoir.

4. **Vérifier** : aucune conversation/message supprimé, RLS intacte, tables
   `chatbot_*` toujours présentes, `anon` sans privilège, webhook 503, pas
   d'envoi Meta.

## 3. Rollback structurel optionnel (destructif — uniquement sur GO distinct)

À n'envisager que si le propriétaire exige la suppression complète des objets
créés **et** après sauvegarde vérifiée (restauration isolée testée ; PITR non
activé). Cette opération est **irréversible
sans restauration** et supprime toutes les données chatbot éventuelles. Elle
n'a **pas** été exécutée.

Ordre indicatif (transaction unique, sauvegarde préalable obligatoire) :

```sql
-- NE PAS EXÉCUTER SANS GO EXPLICITE + SAUVEGARDE VÉRIFIÉE.
-- Ordre corrigé : supprimer d'abord les tables (ce qui retire politiques RLS,
-- triggers, index et dépendances), puis les fonctions, puis les colonnes.
begin;
drop table if exists public.chatbot_transfers;
drop table if exists public.chatbot_messages;
drop table if exists public.chatbot_events;
drop table if exists public.chatbot_conversations;
drop table if exists public.chatbot_ai_config;
drop function if exists public.admin_update_chatbot_transfer(uuid, text);
drop function if exists public.admin_update_chatbot_config(uuid, boolean, boolean, text, boolean, text, text, integer);
drop function if exists public.admin_list_chatbot_transfers(integer);
drop function if exists public.admin_list_chatbot_events(integer);
drop function if exists public.admin_list_chatbot_establishments();
drop function if exists public.admin_chatbot_stats();
-- chatbot_ai_autorise dépend de chatbot_est_manager_courant : la supprimer avant.
drop function if exists public.chatbot_ai_autorise();
drop function if exists public.chatbot_est_manager_courant();
drop function if exists public.chatbot_inserer_message_entrant_idempotent(uuid, uuid, text, jsonb);
alter table public.establishment_whatsapp_config
  drop column if exists chatbot_greeting_ar,
  drop column if exists chatbot_greeting_fr,
  drop column if exists chatbot_handoff_enabled,
  drop column if exists chatbot_language,
  drop column if exists chatbot_enabled;
commit;
```

Précautions :

- **Ne pas supprimer `establishment_whatsapp_config` elle-même** ni les objets
  de rappels de chèques : ils préexistent / sont partagés.
- Si la migration a créé `establishment_whatsapp_config` sur une base où elle
  était absente, vérifier son état avant toute suppression : ne supprimer que
  les colonnes ajoutées, pas la table.
- Les Edge Functions peuvent être laissées déployées mais inactives sans
  configuration ; pour les retirer entièrement, utiliser la console Supabase
  ou `supabase functions delete` avec le flag `--remote=nxmsqqoflskfajqrqddw`
  (hors périmètre du présent paquet, GO séparé).

## 4. En cas d'incident critique

1. Geler les écritures applicatives et SQL, noter l'heure UTC
   (`APPLY_START_EPOCH` consigné au §4 de `PLAN-DEPLOIEMENT.md`).
2. Désactiver fonctionnellement (section 2) immédiatement.
3. Conserver logs, preuves, état des tables.
4. Décider avec le propriétaire : correction ciblée ou restauration à un point
   antérieur vérifié (voir `BACKUP-RESTAURATION.md`). **État vérifié le
   2026-12-28** : sauvegarde logique fraîche `production.dump` (SHA256
   `77670040b8c6d9a8fc26b73ebd29d42ecf53345274e274f70b2193fda0316760`,
   point de restauration `2026-12-28T11:16:35Z UTC`, 0 erreur au test de
   restauration isolé sur PostgreSQL 18.6 local, 113/113 tables et 637/637
   lignes identiques) **disponible et testée** ; **PITR désactivé** (plan free,
   aucun backup physique Supabase listé, add-on payant nécessitant une décision
   propriétaire). Chiffrer la perte de données postérieure au point choisi si
   la restauration est décidée. Ne jamais restaurer directement en Production
   sans GO explicite du propriétaire.
5. Après restauration, vérifier en lecture seule : absence des tables/index/
   fonctions chatbot si point antérieur, objets existants intacts, aucun
   secret stocké, puis re-exécuter `01_precheck.sql` avant toute nouvelle
   tentative.

# Checklist — validation juridique (Maroc) archivage/suppression factures

**Statut : BLOQUÉ externe.** Technique démontrée ≠ conformité juridique certifiée. À transmettre à un professionnel juridique/comptable marocain habilité.

## Contexte technique (démontré)
- La réinitialisation ne supprime pas directement les factures sans trace : les factures/supplier_invoices ciblées sont copiées dans `public.commercial_documents_archive` (payload JSONB complet + `establishment_id`, `doc_type`, `doc_id`, `reset_mode`, `archived_at`, `archived_by`) puis retirées du flux opérationnel.
- Unicité archive `(doc_type, doc_id)` ; FK établissement ; RLS `is_saas_admin()` (lecture SA uniquement) ; grants table-level restreints (authenticated SELECT).
- Isolation par `establishment_id` prouvée par tests SQL (staging, ROLLBACK).
- **Non démontré** : conformité légale marocaine, opposabilité fiscale/comptable, durée/forme de conservation, conservation des pièces jointes physiques/binaires, intégrité probante long terme.

## Points à faire valider par le professionnel (Maroc)
1. **Nature des documents** : factures de vente / factures fournisseurs / avoirs / bons / documents assimilés — quelles catégories sont légalement des pièces comptables obligatoires ?
2. **Durée de conservation** : durée minimale légale applicable (obligations fiscales/comptables/commerciales) et point de départ (émission, clôture exercice, litige, etc.).
3. **Forme de conservation** : conditions d’archivage électronique (intégrité, lisibilité, pérennité, traçabilité, horodatage, non-altération, reproductibilité fidèle).
4. **Suppression du flux opérationnel** : la suppression de la table opérationnelle après copie en archive JSONB est-elle acceptable si l’archive est complète, accessible et fidèle ? Ou faut-il conservation en table opérationnelle « verrouillée » ?
5. **Contenu minimal** : numéro/séquence facture, dates, identités vendeur/acheteur, ICE/IF/RC/TVA (selon cas), montants HT/TVA/TTC, mentions légales, statut, liens paiement/avoir.
6. **Pièces jointes** : PDF/image/signature/justificatifs associés doivent-ils être conservés ? Si oui, durée/format/emplacement.
7. **Séquence/numérotation** : impact d’une réinitialisation sur la continuité/traçabilité des numéros de factures ; obligations de non-réutilisation.
8. **Droit d’accès/contrôle** : capacité à produire les documents en cas de contrôle (administration fiscale, audit, litige) ; délai d’extraction.
9. **Journaux d’audit** : valeur probante du journal `audit_log` (`reset_establishment_operations`, avant/après) ; conservation et protection des logs.
10. **Multi-établissement / isolation** : confirmation que l’archivage par établissement et le contrôle d’accès Super Admin suffisent au regard des obligations.
11. **Données personnelles** : base légale/retention minimisation (si données perso dans factures/clients) — coordination juridique RGPD/local.
12. **Procédure d’approbation** : qui autorise un reset, traçabilité de la demande, double validation, conservation de la preuve d’autorisation.

## Décision à obtenir (écrite)
- [ ] Archivage JSONB actuel accepté / accepté avec conditions / refusé.
- [ ] Suppression opérationnelle post-archivage acceptée / refusée.
- [ ] Durée de conservation requise : ____ ans.
- [ ] Pièces jointes à conserver : oui/non ; modalités.
- [ ] Exigences de numérotation/séquence à respecter.
- [ ] Actions correctives requises avant Production.

## Recommandation prudente (technique, non juridique)
Ne pas activer en Production la suppression de documents légalement conservables tant que la décision écrite ci-dessus n’est pas obtenue. En cas de doute, bloquer la suppression des documents concernés et conserver uniquement l’archivage + verrouillage.
---

## Mise à jour finale (préparation opérationnelle)

### Structure / preuves techniques déjà disponibles
- Table archive: `public.commercial_documents_archive` (id, establishment_id, doc_type, doc_id, payload jsonb, archived_at, archived_by, reset_mode).
- Intégrité technique vérifiée par script lecture seule: `scripts/reset-compte-pro/archive-integrity-check.sql` (colonnes, nulls, orphelins, doublons, cohérence établissement).
- Exécution lecture seule staging (runner sécurisé, ref `yocufscgninxiihwiepa`) réalisée accidentellement 2x lors d'un test `--dry-run` à cause d'un bug de parsing corrigé dans `run-staging-sql.mjs` (`has('dry-run')`). **Aucune modification de données** (script SELECT/DO uniquement). Résultat observé: 0 ligne archive, 0 orphelin, 0 doublon.

### Décisions juridiques encore requises (avocat / expert-comptable Maroc)
1. Durée légale minimale de conservation des factures/avoirs (et pièces liées) applicable au contexte Auto Dyali.
2. Format opposable accepté (PDF, JSON archivé, export signé, etc.) et exigence d'inaltérabilité.
3. Obligations en cas de contrôle fiscal/inspection (délai de production, support).
4. Règle de conservation des brouillons/devis/BL/BC vs factures définitives.
5. Politique de suppression/restauration après archivage (qui peut autoriser, délai, traçabilité).
6. Conditions de stockage (chiffrement, localisation, accès, journalisation).

### Procédure de consultation/restauration (à valider juridiquement)
- Consultation: lecture réservée SA (RLS `is_saas_admin()`), export contrôlé, journal d'accès.
- Restauration: procédure exceptionnelle, documentée, sur décision écrite autorisée, sans écrasement silencieux.
- Aucune purge physique archive sans validation juridique + autorisation écrite.

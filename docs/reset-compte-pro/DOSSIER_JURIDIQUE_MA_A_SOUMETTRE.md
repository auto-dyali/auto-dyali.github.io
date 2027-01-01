# Dossier à soumettre — validation juridique (Maroc) — Reset compte PRO / archivage factures

## Objet
Valider la conformité de la conservation/archivage des factures et documents commerciaux avant suppression opérationnelle lors de « Super Admin → Entreprises → Réinitialiser le compte PRO ».

## Contexte technique (factuel)
- Application: Auto Dyali (SaaS garages). Environnement concerné: Staging validé techniquement; Production non modifiée.
- Action: reset opérationnel d’un établissement (5 modes). Les données opérationnelles ciblées peuvent être supprimées; comptes/rôles/permissions/abonnement/catalogue/clients/fournisseurs/paramètres conservés.
- Factures: avant suppression des liens opérationnels, les factures (`invoices`, `supplier_invoices` selon périmètre) sont archivées dans `public.commercial_documents_archive` (payload JSONB complet + métadonnées).
- Champs archive: `id`, `establishment_id`, `doc_type`, `doc_id`, `payload` (JSONB), `archived_at`, `archived_by`, `reset_mode`.
- Contrôles techniques: RLS activée, policy SELECT réservée `is_saas_admin()`, grants authenticated=SELECT uniquement; intégrité audit lecture seule = 0 orphelin/0 doublon/0 payload null.
- Limite: aucune certification juridique donnée par l’équipe technique.

## Questions à trancher par professionnel compétent (Maroc)
1. Durée minimale de conservation des factures/avoirs/justificatifs liés (B2B/B2C, garage/prestations/pièces).
2. Forme opposable: JSONB + export PDF + journal d’audit suffisent-ils ? signature/horodatage requis ?
3. Exigence d’inaltérabilité: faut-il scellement/hash/WORM/tiers archiveur ?
4. Conservation des pièces associées (devis, BL, BC, paiements, avoirs, logs) et durée.
5. Règles en cas de contrôle fiscal/inspection: délai de restitution, format exigible.
6. Localisation/hébergement des données et obligations applicables.
7. Droit d’accès/suppression/restauration: qui peut agir, procédure, traçabilité.
8. Politique de purge Storage après archivage facture: délai minimal, conditions, preuve.

## Décisions demandées (écrites)
- [ ] Durées de conservation par type de document.
- [ ] Format d’archive opposable accepté.
- [ ] Mécanisme d’inaltérabilité requis (oui/non, lequel).
- [ ] Procédure de consultation/export/restauration validée.
- [ ] Conditions de purge physique autorisée (fichiers/storage) après archivage.
- [ ] Réserves juridiques / actions correctives.

## Pièces jointes à fournir au juriste
- `docs/reset-compte-pro/CLOTURE_PREUVES.md`
- `docs/reset-compte-pro/CHECKLIST_VALIDATION_JURIDIQUE_MA.md`
- Migration: `supabase/migrations/20261231100000_reset_compte_pro.sql`
- Résultat audit intégrité archive (staging read-only, EXECUTED_OK).
- Exemples anonymisés de payload archivés (à produire après autorisation, sans données client réelles).

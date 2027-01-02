# Dossier de livraison — Audit PSR (Staging prêt · Production en attente de GO)

- **Client** : PSR (`40ea985e-e2b1-402e-a6b3-64cb3b11c624`, slug `prs-uto`, plan silver)
- **Date** : 2027-01-02 (v1.1 — CI 398/398)
- **Branche** : `fix/audit-psr-livraison` (commit `53ecd2f` + 1 fix EF)
- **Conformité** : aucune donnée PSR modifiée/perdue · aucun secret versionné · aucune écriture Production

## 1. État livraison

| Élément | Statut | Détail |
|---|---|---|
| Corrections locales | ✅ | permissions réelles, EF fix 398/398, scripts liste blanche étendue |
| Staging corrigé/validé | ✅ | 63/63 PASS v2 + packs de modules/pré-achats appliqués |
| Pack Production (11 migrations) | ✅ PRÊT | liste blanche + contrôles pré/post + sauvegardes + rollbacks |
| CI locale | ✅ | tsc 0 · lint 0 (53 w) · npm test 398/398 · Vitest 166/166 · build 80 pages |
| Rapport mission | ✅ | `MISSION_AUDIT_GLOBAL_LIVRAISON_PSR.md` (384 lignes, actualisé) |
| Pack Production appliqué | ❌ | **NON EXÉCUTÉ** — exige GO explicite propriétaire |
| Test Staging v3 complet | ❌ | **EN ATTENTE** — `STAGING_SERVICE_KEY` dashboard requis |
| Recette Production 9 parcours | ❌ | Interdite sans GO |
| Push / PR | ❌ | **AUCUN PUSH/MERGE** sans autorisation explicite |

## 2. Preuves

| Preuve | Référence |
|---|---|
| CI (2027-01-02) | `npm test` 398/398 · `npm run test:unit` 166/166 · `npx tsc --noEmit` 0 · `npm run lint` 0 · build 80 pages |
| Test Staging v2 | `staging-functional-test-v2.mjs` (63/63) + `staging-functional-results-v2.json` |
| Test Staging v3 | `staging-functional-test-v3.mjs` (prêt, en attente clé dashboard) |
| Pack Production | `PRODUCTION_PACK.md` + liste blanche `scripts/psql-write-production.sh` (10 entrées AUDIT PSR) |
| Sauvegardes | `supabase/verification/auto-d/*.txt` (11 fichiers 2027-01-01) |
| Rollbacks | `supabase/rollbacks/auto-d/*.sql` (anti-destruction, 12+ fichiers) |
| Rapport | `MISSION_AUDIT_GLOBAL_LIVRAISON_PSR.md` |
| PR proposée | `PR_DRAFT.md` (prête à pousser après approbation) |

## 3. 9 parcours métier (cible : VALIDÉ Staging + Production)

| # | Parcours | Staging | Production | Statut |
|---|---|---|---|---|
| 1 | Connexion/garde rôles/MDP | VALIDÉ | NON TESTÉ | VALIDÉ Staging |
| 2 | Gestion équipe (création compte, fiche liée, quotas) | VALIDÉ | backfill requis | PARTIEL |
| 3 | Forfait/plans/permissions | VALIDÉ Staging (23 silver) | 29 → 23 à appliquer | BLOQUÉ R-05 |
| 4 | Catalogue & stock | VALIDÉ | NON TESTÉ | BLOQUÉ R-01 (Production) |
| 5 | Caisse/POS & remboursement | VALIDÉ | B-02 absente | BLOQUÉ R-02/R-03 |
| 6 | Atelier & Employé | VALIDÉ (drift manager Staging corrigé) | PARTIEL | BLOQUÉ R-04 (fiche Hassan) |
| 7 | Clients/véhicules/achats | PARTIEL | NON TESTÉ | BLOQUÉ R-01 |
| 8 | Modules avancés | VALIDÉ Staging (packs) | pack prêt | BLOQUÉ R-06 (pack prêt, Production non appliquée, v3 en attente clé) |
| 9 | Isolation/sécurité anon/RLS | VALIDÉ | 4 tables sans RLS | BLOQUÉ R-01/R-08 |

## 4. Blocages réels (rien d'autre)

1. **`STAGING_SERVICE_KEY` dashboard** — nécessaire pour le test v3 complet Staging. Aucun secret ni clé dans l'environnement shell actuel ; ne jamais fabriquer ; demander à un administrateur autorisé.
2. **GO Production explicite** — nécessaire pour appliquer les 11 migrations du pack. Le script Production refuse sans `--go` + `--confirm-project=nxmsqqoflskfajqrqddw`.
3. **Validation commerciale SILVER** — retrait des 6 clés hors contrat (ai/automation/analytics/multisite/whatsapp/advanced_suppliers) : validation commerciale + GO.
4. **Push/PR** — non effectué sans autorisation explicite (aucune push/merge entreprise).

## 5. Ce qui est à faire après le GO (ordre)

1. Re-valider les pré-requis (`--dry-run`, `--check`) — lecture seule.
2. Appliquer le pack Production dans l'ordre (11 migrations via `psql-write-production.sh`, sauvegarde auto + contrôle post).
3. Exécuter le test v3 Staging complet (avec clé dashboard) + nettoyage vérifié.
4. Recette 9 parcours sur Staging + Production.
5. Vérifier post-déploiement (fiches, plan, permissions, empreinte stock, 0 résidu).
6. Mettre à jour le rapport + PR + livraison dossier final.

## 6. Références

- `docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md`
- `docs/missions/preuves/audit-psr-livraison/PR_DRAFT.md`
- `docs/missions/preuves/audit-psr-livraison/staging-functional-test-v3.mjs`
- `docs/missions/MISSION_AUDIT_GLOBAL_LIVRAISON_PSR.md`
- `scripts/psql-write-production.sh` · `scripts/psql-write-staging.sh`
- `supabase/migrations/` · `supabase/rollbacks/auto-d/`

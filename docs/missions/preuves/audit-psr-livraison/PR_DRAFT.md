# PR proposée — Audit PSR : corrections + pack Production (préparation)

- **Base** : `main` (ou `origin/main` à la publication)
- **Branche** : `fix/audit-psr-livraison` (commit `53ecd2f`)
- **Modification non poussée** : aucune push/merge sans autorisation explicite du propriétaire.

## Titre

`fix(audit-psr): aligner permissions réelles + modules Staging + pack Production`

## Corps de la PR

### Contexte
Audit global livraison client PSR (établissement `PSR`, plan SILVER, Staging `yocufscgninxiihwiepa`, Production `nxmsqqoflskfajqrqddw`). Ce PR met à jour :

1. **Corrections locales/code** — permissions-module (clés `plan_features` réelles), sales-history (`module pos` seul), print-pro (lecture `permissions` filtrée), stock (`product_lots`).
2. **Edge Function create-member-account** — alignement du contrat de complexité de mot de passe (8+/minuscule/chiffre/spécial) — échec test `create-member-account` résolu (398/398 vs 397/398).
3. **Packs Staging appliqués** (idempotents, 0 perte de données) : 0013/0015/0016/0018/0023/0024/`20270101124000`/`20270101124500`/`20270101125000`/`20270101126000` + `0015/0018/0029` non re-appliqués en Production (tables/policies/ACL préexistantes).
4. **Pack Production préparé** (11 migrations, contrôles pré/post, sauvegardes auto, rollbacks anti-destruction, liste blanche étendue) — **jamais exécuté**, en attente de GO explicite.
5. **Rapport mission actualisé** (§1/§4/§6/§8/§9/§10, 384 lignes).

### Preuves CI (2027-01-02)
- `tsc` 0 erreurs · `npm run lint` 0 erreurs (53 warnings, base inchangée)
- `npm test` **398/398 pass** (échec `create-member-account` résolu — minuscule absente)
- `npm run test:unit` **166/166 pass** (17 fichiers)
- Build Next (Turbopack) 80 pages OK
- Deno check `create-member-account` OK · ESLint EF 0

### Migrations Production (NON APPLIQUÉES — GO explicite requis)
Voir `docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md` :
1. `20261211090000_refund_pos_sale_role_guard` (B-02)
2. `20270101120000_audit_psr_perm_guards` (S-01/S-02)
3. `20270101121000_audit_psr_backfill_employee_fiches` (S-03)
4. `20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED`
5. `20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED`
6. `0013_tires_and_quotes` → 7. `0016_vehicle_catalog_compat` → 8. `0023_scan_pro_barcodes` → 9. `0024_print_pro` → 10. `20270101125000_audit_psr_pre_purchase_backend` → 11. `20270101126000_audit_psr_module_guards_hardening`

### Blocages (aucun GO Production émis)
- Test Staging v3 complet : en attente de `STAGING_SERVICE_KEY` dashboard Supabase (par un administrateur autorisé)
- Pack Production : en attente de GO explicite
- Recette Production 9 parcours : interdite sans GO

### Acceptance critère de clôture
- [ ] GO explicite propriétaire → application pack Production (11 migrations) avec contrôle pré/post
- [ ] Staging v3 complet exécuté (key dashboard) → nettoyage vérifié
- [ ] Recette 9 parcours sur Staging + Production
- [ ] CI 398/398 (alignée sur le PR)
- [ ] Aucune donnée PSR modifiée/perdue

## Fichiers clés
- `docs/missions/MISSION_AUDIT_GLOBAL_LIVRAISON_PSR.md` — rapport (384 lignes)
- `docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md` — pack Production (11 migrations)
- `docs/missions/preuves/audit-psr-livraison/staging-functional-test-v3.mjs` — test v3 (prêt)
- `scripts/psql-write-production.sh` / `scripts/psql-write-staging.sh` — scripts Staging/Production (liste blanche)
- `supabase/migrations/` + `supabase/rollbacks/auto-d/` — migrations et rollbacks

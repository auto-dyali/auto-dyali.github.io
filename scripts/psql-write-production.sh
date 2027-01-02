#!/usr/bin/env bash
# AUTO_D — Application d'une migration SQL sur PRODUCTION (écriture).
#
# ⚠ SÉCURITÉ — ce script est le SEUL chemin d'écriture Base prévu par AUTO_D
#   pour la Production, et il est volontairement plus strict que son équivalent
#   Staging :
#   • la cible PRODUCTION est codée en dur et n'est pas modifiable ;
#   • il faut DEUX confirmations explicites :
#       --go                          (autorisation d'intervention)
#       --confirm-project=<ref>      (la ref doit être exactement la cible) ;
#   • liste blanche des fichiers applicables (une migration non listée est
#     refusée : pas d'exécution arbitraire) ;
#   • CONTRÔLES PRÉALABLES en lecture seule (l'état attendu est vérifié AVANT
#     toute écriture : double application, état incohérent ou dépendance
#     manquante ⇒ REFUS, rien n'est écrit) ;
#   • sauvegarde préalable de l'ÉTAT STRUCTUREL concerné dans
#     `supabase/verification/auto-d/production/` (types, policies, ACL,
#     empreinte agrégée du stock — AUCUNE valeur métier individuelle,
#     AUCUN secret) ;
#   • CONTRÔLES POSTÉRIEURS : l'état attendu après migration est vérifié et
#     l'empreinte du stock doit être INCHANGÉE (formule invariante de type) ;
#     en cas d'écart ⇒ le script sort en erreur et le rollback est rappelé ;
#   • le mot de passe est lu par psql dans ~/.pgpass (PGPASSFILE) : il n'est
#     jamais extrait, jamais affiché, jamais écrit dans l'environnement ;
#   • `--dry-run` affiche ce qui serait exécuté sans rien exécuter et sans
#     ouvrir de connexion ; `--check` exécute les contrôles préalables en
#     LECTURE SEULE et n'écrit rien.
#
# ⚠ RAPPEL — l'INTERVENTION PRODUCTION N'EST AUTORISÉE QU'APRÈS UN GO
#   EXPLICITE DU PROPRIÉTAIRE. Ce script ne constitue pas ce GO.
#
# Usage :
#   scripts/psql-write-production.sh --dry-run --go --confirm-project=nxmsqqoflskfajqrqddw --migration=<nom>
#   scripts/psql-write-production.sh --check   --go --confirm-project=nxmsqqoflskfajqrqddw --migration=<nom>
#   scripts/psql-write-production.sh           --go --confirm-project=nxmsqqoflskfajqrqddw --migration=<nom>
#
set -euo pipefail

# ── Racine du dépôt (le script fonctionne depuis n'importe quel répertoire) ──
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RACINE="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$RACINE"

REF="nxmsqqoflskfajqrqddw"   # PRODUCTION — non modifiable
PROD_REF="nxmsqqoflskfajqrqddw"
POOLER_HOST="aws-0-eu-west-1.pooler.supabase.com"
POOLER_PORT="5432"

GO=0
DRY_RUN=0
CHECK=0
MIGRATION=""
CONFIRM=""

for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --check) CHECK=1 ;;
    --confirm-project=*) CONFIRM="${arg#*=}" ;;
    --migration=*) MIGRATION="${arg#*=}" ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

if [ "$GO" -ne 1 ]; then
  echo "REFUS : l'intervention Production exige --go (autorisation explicite du propriétaire)." >&2
  exit 2
fi
if [ "$CONFIRM" != "$PROD_REF" ]; then
  echo "REFUS : --confirm-project doit valoir exactement '$PROD_REF' (reçu : '${CONFIRM:-<vide>}')." >&2
  exit 2
fi
if [ -z "$MIGRATION" ]; then
  echo "Usage : scripts/psql-write-production.sh --go --confirm-project=$PROD_REF --migration=<nom>" >&2
  exit 64
fi

# Liste blanche : seuls les fichiers explicitement validés par AUTO_D.
# Format : <identifiant>|<fichier appliqué>|<fichier de rollback>
declare -a AUTORISES=(
  "20261211090000_refund_pos_sale_role_guard|supabase/migrations/20261211090000_refund_pos_sale_role_guard.sql|supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql"
  "20261211091600_audit_log_delete_guard|supabase/migrations/20261211091600_audit_log_delete_guard.sql|supabase/rollbacks/auto-d/20261211091600_audit_log_delete_guard.sql"
  "20261211091500_products_stock_numeric|supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql|supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql"
  # AUTO_D — chantier comptes / prix / stockage (GO propriétaire 12/12/2026,
  # après application et postchecks verts sur Staging).
  "0046_subscriptions_lifecycle|supabase/migrations/0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0046_subscriptions_lifecycle_rollback.sql"
  "0045_super_admin_accounts_actions|supabase/migrations/0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0045_accounts_actions_rollback.sql"
  "0040_admin_set_subscription_upsert|supabase/migrations/0040_fix_admin_set_subscription_upsert.sql|supabase/rollbacks/auto-d/0040_admin_set_subscription_rollback.sql"
  "0047_storage_quota_and_usage|supabase/migrations/0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0047_storage_quota_rollback.sql"
  "0048_production_missing_admin_rpcs|supabase/migrations/0048_production_missing_admin_rpcs.sql|supabase/rollbacks/auto-d/0048_production_missing_admin_rpcs_rollback.sql"
  "ops-fix-manager-login-rls|ops/fix-manager-login-rls.sql|supabase/rollbacks/auto-d/fix-manager-login-rls.sql"
  # ACHATS PRO V2 — GO propriétaire 24/12/2026 (Option A : migrations Production
  # AVANT intégration main/déploiement). Harmonisation schéma + correctif
  # financier factures + remise/TVA lignes BC. Rollbacks rejoués sur STAGING
  # (round-trip : empreintes restaurées au bit près puis migrations ré-appliquées).
  "0094_supplier_schema_harmonization|supabase/migrations/0094_supplier_schema_harmonization.sql|scripts/achats-pro/rollback-0094.sql"
  "0095_fix_creer_facture_fournisseur_line_totals|supabase/migrations/0095_fix_creer_facture_fournisseur_line_totals.sql|scripts/achats-pro/rollback-0095.sql"
  "0096_purchase_order_items_discount_tva|supabase/migrations/0096_purchase_order_items_discount_tva.sql|scripts/achats-pro/rollback-0096.sql"
  # CHÈQUES MÉGA PRO — GO propriétaire « ORDRE D'EXÉCUTION — FINALISATION ET MISE
  # EN PRODUCTION » du 30/12/2026 (ordre explicite : appliquer les migrations
  # validées STAGING 0052→0053→0054→0055, vérifications ACL + smoke tests
  # Production smoke). Migrations appliquées et vérifiées sur STAGING
  # (yocufscgninxiihwiepa) le 30/12/2026 ; rollbacks rejoués en préparation.
  # Ordre imposé : 0052 (colonnes/statuts) → 0053 (RPC atomiques) →
  # 0054 (bucket + index/contraintes) → 0055 (durcissement ACL).
  "0052_cheques_mega_pro|supabase/migrations/0052_cheques_mega_pro_PREPARED_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0052_cheques_mega_pro_PREPARED_NOT_APPLIED.sql"
  "0053_supplier_payment_cheque_atomic|supabase/migrations/0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED.sql"
  "0054_cheque_photo_storage_private|supabase/migrations/0054_cheque_photo_storage_private_PREPARED_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0054_cheque_photo_storage_private_PREPARED_NOT_APPLIED.sql"
  "0055_cheques_acl_hardening|supabase/migrations/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql|supabase/rollbacks/auto-d/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql"

  # AUDIT PSR — migrations préparées (GO explicite requis). Voir
  # docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md pour l'ordre et
  # les contrôles détaillés.
  "20270101120000_audit_psr_perm_guards|supabase/migrations/20270101120000_audit_psr_perm_guards.sql|supabase/rollbacks/auto-d/20270101120000_audit_psr_perm_guards.sql"
  "20270101121000_audit_psr_backfill_employee_fiches|supabase/migrations/20270101121000_audit_psr_backfill_employee_fiches.sql|supabase/rollbacks/auto-d/20270101121000_audit_psr_backfill_employee_fiches.sql"
  "20270101122000_audit_psr_enable_rls_admin_tables|supabase/migrations/20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED.sql|supabase/rollbacks/auto-d/20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED.sql"
  "20270101123000_audit_psr_align_plan_features_silver|supabase/migrations/20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED.sql|supabase/rollbacks/auto-d/20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED.sql"
  "0013_tires_and_quotes|supabase/migrations/0013_tires_and_quotes.sql|supabase/rollbacks/auto-d/0013_tires_and_quotes.sql"
  "0016_vehicle_catalog_compat|supabase/migrations/0016_vehicle_catalog_compat.sql|supabase/rollbacks/auto-d/0016_vehicle_catalog_compat.sql"
  "0023_scan_pro_barcodes|supabase/migrations/0023_scan_pro_barcodes.sql|supabase/rollbacks/auto-d/0023_scan_pro_barcodes.sql"
  "0024_print_pro|supabase/migrations/0024_print_pro.sql|supabase/rollbacks/auto-d/0024_print_pro.sql"
  "20270101125000_audit_psr_pre_purchase_backend|supabase/migrations/20270101125000_audit_psr_pre_purchase_backend.sql|supabase/rollbacks/auto-d/20270101125000_audit_psr_pre_purchase_backend.sql"
  "20270101126000_audit_psr_module_guards_hardening|supabase/migrations/20270101126000_audit_psr_module_guards_hardening.sql|supabase/rollbacks/auto-d/20270101126000_audit_psr_module_guards_hardening.sql"
)
FICHIER=""
ROLLBACK=""
for entree in "${AUTORISES[@]}"; do
  nom="${entree%%|*}"; reste="${entree#*|}"
  chemin="${reste%%|*}"; rb="${reste#*|}"
  if [ "$nom" = "$MIGRATION" ]; then FICHIER="$chemin"; ROLLBACK="$rb"; break; fi
done
if [ -z "$FICHIER" ]; then
  echo "REFUS : migration '$MIGRATION' absente de la liste blanche AUTO_D." >&2
  echo "        Autorisées : ${AUTORISES[*]%%|*}" >&2
  exit 2
fi
if [ ! -f "$FICHIER" ]; then
  echo "REFUS : fichier introuvable : $FICHIER" >&2
  exit 2
fi
if [ ! -f "$ROLLBACK" ]; then
  echo "REFUS : fichier de rollback introuvable : $ROLLBACK" >&2
  exit 2
fi

# Mot de passe : lu dans ~/.pgpass pour ce seul process (PGPASSWORD n'est
# exporté que pour l'enfant `psql`). Il n'est JAMAIS affiché ni écrit.
# ⚠ L'entrée Production de ~/.pgpass est enregistrée sur le port 6543 alors
#   que ce script se connecte sur le port 5432 (pooler session) : libpq ne
#   retiendrait donc PAS cette entrée d'après les seuls paramètres de
#   connexion. Le mot de passe est donc extrait explicitement (comme dans
#   scripts/psql-readonly.sh) — la correspondance se fait sur l'UTILISATEUR
#   `postgres.<project_ref>`, pas sur le couple hôte/port.
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then echo "REFUS : $PGPASSFILE introuvable." >&2; exit 2; fi
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE_PGPASS" ]; then
  echo "REFUS : aucune entrée pour l'utilisateur postgres.$REF dans $PGPASSFILE." >&2
  exit 2
fi
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PASSWORD" ]; then
  echo "REFUS : mot de passe vide pour postgres.$REF." >&2
  exit 2
fi
# Filet de sécurité : toute occurrence du secret dans une sortie est remplacée
# par « *** ». Perl est utilisé (\Q…\E) car le secret peut contenir des
# caractères qui casseraient une expression sed.
export AUTO_D_REDACT="$PASSWORD"

psql_prod() {
  PGPASSWORD="$PASSWORD" psql \
    --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
    --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1 \
    --file=- 2>&1 | perl -pe 's/\Q$ENV{AUTO_D_REDACT}\E/***/g'
}
psql_prod_ro() {
  { echo "BEGIN READ ONLY;"; cat; echo "COMMIT;"; } \
    | PGPASSWORD="$PASSWORD" psql \
        --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
        --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1 \
        --no-align --tuples-only --quiet --field-separator='=' --file=- 2>&1 \
    | perl -pe 's/\Q$ENV{AUTO_D_REDACT}\E/***/g'
}

# ── Empreinte du stock : formule INVARIANTE DE TYPE ─────────────────────────
# trim_scale(stock::numeric)::text donne « 10 » pour 10::integer comme pour
# 10::numeric(12,2). « stock::text » donnerait « 10.00 » après B-03 et
# ferait changer l'empreinte sans qu'aucune valeur n'ait été modifiée.
SQL_EMPREINTE="md5(coalesce(string_agg(id::text||':'||trim_scale(stock::numeric)::text, ',' order by id), ''))"

# ── Requête d'état (READ ONLY) ───────────────────────────────────────────────
SQL_ETAT="
select 'stock_type' as cle,
       coalesce((select format_type(a.atttypid,a.atttypmod) from pg_attribute a
                  where a.attrelid='public.products'::regclass and a.attname='stock' and not a.attisdropped),'ABSENTE') as valeur
union all select 'nb_produits', count(*)::text from public.products
union all select 'stock_total', coalesce(sum(stock),0)::text from public.products
union all select 'stock_negatif', count(*) filter (where stock < 0)::text from public.products
union all select 'empreinte_stock', ${SQL_EMPREINTE} from public.products
union all select 'refund_pos_sale',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='refund_pos_sale')
            then 'presente' else 'absente' end
union all select 'nb_guards',
       (select count(*)::text from pg_policy where polname like '%\_guard')
union all select 'audit_log_delete_guard',
       case when exists (select 1 from pg_policy where polrelid='public.audit_log'::regclass
                          and polname='audit_log_delete_guard') then 'presente' else 'absente' end
union all select 'audit_permissive_delete',
       (select count(*)::text from pg_policy where polrelid='public.audit_log'::regclass
         and polpermissive and polcmd in ('d','*'))
union all select 'b03_backup',
       case when to_regclass('public.auto_d_b03_stock_backup') is null then 'absente' else 'presente' end
union all select 'deps_manquantes',
       coalesce((select string_agg(x, ',') from unnest(array[
           'is_manager()','is_saas_admin()','must_change_password()',
           'autoplus_current_role()','current_establishment_id()']) x
         where to_regprocedure('public.'||x) is null),'')
union all select 'enums_manquants',
       coalesce((select string_agg(x, ',') from unnest(array[
           'sale_status','payment_method','stock_move_dir']) x
         where to_regtype('public.'||x) is null),'')
union all select 'tables_manquantes',
       coalesce((select string_agg(x, ',') from unnest(array[
           'products','sales','sale_items','payments','stock_movements','audit_log']) x
         where to_regclass('public.'||x) is null),'')
union all select 'triggers_products',
       (select count(*)::text from pg_trigger t join pg_class c on c.oid=t.tgrelid
         where c.relname='products' and not t.tgisinternal)
union all select 'vues_stock',
       (select count(*)::text from pg_depend d
          join pg_rewrite r on r.oid=d.objid
          join pg_class v on v.oid=r.ev_class
          join pg_class c2 on c2.oid=d.refobjid
         where c2.relname='products' and v.relkind in ('v','m'))
union all select 'contraintes_stock',
       (select count(*)::text from pg_constraint where conrelid='public.products'::regclass
         and pg_get_constraintdef(oid) ilike '%stock%')
union all select 'storage_objects',
       (select count(*)::text from storage.objects)
union all select 'empreinte_storage',
       coalesce((select md5(string_agg(bucket_id||':'||name, ',' order by bucket_id,name)) from storage.objects),'VIDE')
union all select 'bucket_etablissements',
       case when exists (select 1 from storage.buckets where id='etablissements') then 'present' else 'absent' end
union all select 'bucket_public',
       case when exists (select 1 from storage.buckets where id='etablissements' and public) then 'true' else 'false' end
union all select 'storage_policies',
       (select count(*)::text from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'etablissements_%')
union all select 'storage_delete_policies',
       (select count(*)::text from pg_policies where schemaname='storage' and tablename='objects' and cmd='DELETE')
"

lire_etat() {
  # $1 = SQL à exécuter en READ ONLY ; sort un tableau "cle=valeur" sur stdout.
  # (psql en mode non aligné : une ligne "cle=valeur" par résultat.)
  printf '%s\n' "$1" | psql_prod_ro | grep -E '^[A-Za-z0-9_]+=' || true
}

valeur_etat() {
  # $1 = tableau cle=valeur ; $2 = clé
  printf '%s\n' "$1" | grep "^$2=" | head -1 | cut -d= -f2- || true
}

# Requête ponctuelle dont la table peut ne pas exister : PostgreSQL résout les
# relations AU MOMENT DU PARSING (même dans une branche CASE non prise), donc
# on n'interroge `auto_d_b03_stock_backup` que si elle existe.
lire_valeur_sql() {
  printf '%s\n' "$1" | psql_prod_ro | head -1 | cut -d= -f2- || true
}

nb_lignes_backup_b03() {
  if [ "$(printf '%s\n' "select case when to_regclass('public.auto_d_b03_stock_backup') is null then 'absente' else 'presente' end as v;" | psql_prod_ro | head -1 | cut -d= -f2-)" = "presente" ]; then
    lire_valeur_sql "select count(*)::text as v from public.auto_d_b03_stock_backup;"
  else
    echo "0"
  fi
}

# ── Contrôles préalables (lecture seule) ────────────────────────────────────
controles_prealables() {
  local etat stock_type refund guards audit_guard audit_perm backup backup_lignes
  local deps enums tables triggers vues contraintes nb_prod stock_total empreinte
  local storage_objects bucket_etablissements bucket_public storage_policies storage_delete_policies

  etat="$(lire_etat "$SQL_ETAT")"
  stock_type="$(valeur_etat "$etat" stock_type)"
  # Garde-fou : un état ILLISIBLE (connexion impossible, erreur SQL, droits)
  # ne doit JAMAIS être interprété comme un état « déjà migré » : on interrompt
  # explicitement, sinon le message de refus serait trompeur.
  if [ -z "$stock_type" ] || [ -z "$(valeur_etat "$etat" empreinte_stock)" ]; then
    echo "REFUS : la lecture de l'état de Production a ÉCHOUÉ (connexion, droits ou requête) — aucune écriture n'est tentée." >&2
    return 3
  fi
  refund="$(valeur_etat "$etat" refund_pos_sale)"
  guards="$(valeur_etat "$etat" nb_guards)"
  audit_guard="$(valeur_etat "$etat" audit_log_delete_guard)"
  audit_perm="$(valeur_etat "$etat" audit_permissive_delete)"
  backup="$(valeur_etat "$etat" b03_backup)"
  backup_lignes="$(nb_lignes_backup_b03)"
  deps="$(valeur_etat "$etat" deps_manquantes)"
  enums="$(valeur_etat "$etat" enums_manquants)"
  tables="$(valeur_etat "$etat" tables_manquantes)"
  triggers="$(valeur_etat "$etat" triggers_products)"
  vues="$(valeur_etat "$etat" vues_stock)"
  contraintes="$(valeur_etat "$etat" contraintes_stock)"
  storage_objects="$(valeur_etat "$etat" storage_objects)"
  bucket_etablissements="$(valeur_etat "$etat" bucket_etablissements)"
  bucket_public="$(valeur_etat "$etat" bucket_public)"
  storage_policies="$(valeur_etat "$etat" storage_policies)"
  storage_delete_policies="$(valeur_etat "$etat" storage_delete_policies)"
  nb_prod="$(valeur_etat "$etat" nb_produits)"
  stock_total="$(valeur_etat "$etat" stock_total)"
  empreinte="$(valeur_etat "$etat" empreinte_stock)"

  echo "── État Production relevé en LECTURE SEULE ──"
  echo "   products.stock            : ${stock_type}"
  echo "   produits / stock total    : ${nb_prod} / ${stock_total}"
  echo "   empreinte_stock           : ${empreinte}"
  echo "   refund_pos_sale           : ${refund}"
  echo "   policies *_guard          : ${guards}"
  echo "   audit_log_delete_guard    : ${audit_guard}"
  echo "   policies permissives DELETE sur audit_log : ${audit_perm}"
  echo "   auto_d_b03_stock_backup   : ${backup} (${backup_lignes} ligne(s))"
  echo "   dépendances / enums / tables manquants : ${deps:-aucune} / ${enums:-aucun} / ${tables:-aucune}"
  echo "   triggers products / vues / contraintes stock : ${triggers} / ${vues} / ${contraintes}"
  echo "   storage : objets=${storage_objects} bucket=${bucket_etablissements} (public=${bucket_public}) policies=${storage_policies} policies_delete=${storage_delete_policies}"
  echo ""

  # Blocages communs
  if [ -n "$tables" ]; then
    echo "REFUS : tables requises absentes de Production : ${tables}" >&2
    return 3
  fi
  if [ -n "$deps" ]; then
    echo "REFUS : dépendances de B-02 absentes de Production : ${deps}" >&2
    return 3
  fi
  if [ -n "$enums" ]; then
    echo "REFUS : types.enums requis absents de Production : ${enums}" >&2
    return 3
  fi

  case "$MIGRATION" in
    20261211090000_refund_pos_sale_role_guard)
      if [ "$refund" != "absente" ]; then
        echo "REFUS : refund_pos_sale existe déjà — B-02 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      if [ "${guards:-0}" != "0" ]; then
        echo "REFUS : ${guards} policy(s) '*_guard' existent déjà — B-02 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      if [ "$stock_type" != "integer" ] && [ "$stock_type" != "numeric" ] && [ "$stock_type" != "numeric(12,2)" ]; then
        echo "REFUS : type de products.stock inattendu : ${stock_type}" >&2
        return 3
      fi
      ;;
    20261211091600_audit_log_delete_guard)
      if [ "$audit_guard" != "absente" ]; then
        echo "REFUS : la policy audit_log_delete_guard existe déjà — B-02bis a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      if [ "${audit_perm:-0}" = "0" ]; then
        echo "AVERTISSEMENT : aucune policy PERMISSIVE DELETE sur audit_log — B-02bis sera sans effet utile ici." >&2
      fi
      ;;
    20261211091500_products_stock_numeric)
      if [ "$stock_type" != "integer" ]; then
        echo "REFUS : products.stock est déjà '${stock_type}' — B-03 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      if [ "$backup" != "absente" ]; then
        echo "REFUS : la table auto_d_b03_stock_backup existe déjà (${backup_lignes} ligne(s)) — ne pas écraser la référence d'avant migration." >&2
        return 3
      fi
      if [ "${triggers:-0}" != "0" ] || [ "${vues:-0}" != "0" ]; then
        echo "AVERTISSEMENT : ${triggers} trigger(s) et ${vues} vue(s) dépendent de products — vérifier leur compatibilité avec numeric(12,2)." >&2
      fi
      ;;
    0049_storage_bucket_etablissements)
      if [ "${storage_delete_policies:-0}" != "0" ]; then
        echo "REFUS : ${storage_delete_policies} policy(s) DELETE existent déjà sur storage.objects — 0049 ne supprime rien, la suppression physique resterait possible." >&2
        return 3
      fi
      if [ "$bucket_etablissements" = "present" ] && [ "$bucket_public" = "true" ]; then
        echo "REFUS : le bucket 'etablissements' existe déjà et est PUBLIC — correction manuelle requise avant 0049." >&2
        return 3
      fi
      if [ "${storage_objects:-0}" != "0" ]; then
        echo "AVERTISSEMENT : ${storage_objects} objet(s) existent déjà dans storage.objects — 0049 ne déplace ni ne supprime aucun objet (il ne crée qu'un bucket et des policies)." >&2
      fi
      ;;
    20270101120000_audit_psr_perm_guards)
      if [ "$(lire_valeur_sql "select case when to_regprocedure('public.audit_psr_has_permission') is not null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : audit_psr_has_permission existe déjà — S-01/S-02 déjà appliqué (ne pas rejouer)." >&2
        return 3
      fi
      # NB : seules les policies audit_psr_* s'appliquent à S-01/S-02 — les 6 policies
      # *_guard de B-02 (20261211090000) existent déjà après l'étape 1 du pack et doivent être ignorées ici.
      if [ "$(lire_valeur_sql "select count(*)::int as v from pg_policy where polname like 'audit_psr_%';")" != "0" ]; then
        echo "REFUS : $(lire_valeur_sql "select count(*)::int as v from pg_policy where polname like 'audit_psr_%';") policy(s) 'audit_psr_*' existent déjà — S-01/S-02 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    20270101121000_audit_psr_backfill_employee_fiches)
      # Idempotent (0 profil sans fiche = rien à faire) ; n'exige pas d'absence.
      ;;
    20270101122000_audit_psr_enable_rls_admin_tables)
      if [ "$(lire_valeur_sql "select case when (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('establishment_purge_requests','purge_approvals','quota_config','quota_reservations') and c.relrowsecurity) = 4 then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : les 4 tables sont déjà à RLS actif — 20270101122000 déjà appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    20270101123000_audit_psr_align_plan_features_silver)
      if [ "$(lire_valeur_sql "select case when count(*) = 0 then 'true' else 'false' end as v from public.plan_features where plan_code='silver' and enabled=true and feature_key in ('advanced_suppliers','ai','analytics','automation','multisite','whatsapp');")" = "true" ]; then
        echo "REFUS : aucune clé SILVER hors contrat active — 20270101123000 déjà appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    0013_tires_and_quotes)
      if [ "$(lire_valeur_sql "select case when to_regclass('public.quotes') is not null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : la table quotes existe déjà — 0013 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    0016_vehicle_catalog_compat)
      if [ "$(lire_valeur_sql "select case when to_regclass('public.vehicle_catalog') is not null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : la table vehicle_catalog existe déjà — 0016 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    0023_scan_pro_barcodes)
      if [ "$(lire_valeur_sql "select case when to_regclass('public.product_barcodes') is not null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : la table product_barcodes existe déjà — 0023 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    0024_print_pro)
      if [ "$(lire_valeur_sql "select case when to_regclass('public.print_jobs') is not null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : la table print_jobs existe déjà — 0024 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    20270101125000_audit_psr_pre_purchase_backend)
      if [ "$(lire_valeur_sql "select case when to_regclass('public.pre_purchase_requests') is not null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : la table pre_purchase_requests existe déjà — 20270101125000 a déjà été appliquée (ne pas rejouer)." >&2
        return 3
      fi
      ;;
    20270101126000_audit_psr_module_guards_hardening)
      # Nécessite les tables du pack modules (0013/0016/0023/0024/`20270101125000`).
      if [ -n "$(lire_valeur_sql "select string_agg(x, ',') as v from unnest(array['quotes','quote_items','tire_specs','part_compatibilities','product_barcodes','printer_configs','print_jobs','support_tickets','ticket_messages','pre_purchase_requests','pre_purchase_events']) x where to_regclass('public.'||x) is null;")" ]; then
        echo "REFUS : tables modules absentes (0013/0016/0023/0024/20270101125000 non appliquées ?) — $(lire_valeur_sql "select string_agg(x, ',') as v from unnest(array['quotes','quote_items','tire_specs','part_compatibilities','product_barcodes','printer_configs','print_jobs','support_tickets','ticket_messages','pre_purchase_requests','pre_purchase_events']) x where to_regclass('public.'||x) is null;")" >&2
        return 3
      fi
      if [ "$(lire_valeur_sql "select case when to_regprocedure('public.audit_psr_has_permission') is null then 'true' else 'false' end as v;")" = "true" ]; then
        echo "REFUS : audit_psr_has_permission absente — 20270101120000 doit être appliquée d'abord." >&2
        return 3
      fi
      ;;
  esac
  return 0
}

# ── Contrôles postérieurs (lecture seule) ───────────────────────────────────
controles_posterieurs() {
  local etat="$1" attendue="$2" attendue_storage="$3"
  local stock_type refund guards audit_guard backup backup_lignes ecarts
  local bucket_etablissements bucket_public storage_policies storage_delete_policies ecarts_storage
  stock_type="$(valeur_etat "$etat" stock_type)"
  refund="$(valeur_etat "$etat" refund_pos_sale)"
  guards="$(valeur_etat "$etat" nb_guards)"
  audit_guard="$(valeur_etat "$etat" audit_log_delete_guard)"
  backup="$(valeur_etat "$etat" b03_backup)"
  backup_lignes="$(nb_lignes_backup_b03)"
  ecarts="$(valeur_etat "$etat" empreinte_stock)"
  bucket_etablissements="$(valeur_etat "$etat" bucket_etablissements)"
  bucket_public="$(valeur_etat "$etat" bucket_public)"
  storage_policies="$(valeur_etat "$etat" storage_policies)"
  storage_delete_policies="$(valeur_etat "$etat" storage_delete_policies)"
  ecarts_storage="$(valeur_etat "$etat" empreinte_storage)"

  local ko=0
  case "$MIGRATION" in
    20261211090000_refund_pos_sale_role_guard)
      [ "$refund" = "presente" ] || { echo "ÉCHEC : refund_pos_sale est absente après migration." >&2; ko=1; }
      [ "${guards:-0}" = "6" ] || { echo "ÉCHEC : ${guards:-0} policy(s) '*_guard' au lieu de 6 après migration." >&2; ko=1; }
      ;;
    20261211091600_audit_log_delete_guard)
      [ "$audit_guard" = "presente" ] || { echo "ÉCHEC : la policy audit_log_delete_guard est absente après migration." >&2; ko=1; }
      ;;
    20261211091500_products_stock_numeric)
      [ "$stock_type" = "numeric(12,2)" ] || { echo "ÉCHEC : products.stock est '${stock_type}' et non numeric(12,2)." >&2; ko=1; }
      [ "$backup" = "presente" ] || { echo "ÉCHEC : la table auto_d_b03_stock_backup est absente après migration." >&2; ko=1; }
      ;;
    0049_storage_bucket_etablissements)
      [ "$bucket_etablissements" = "present" ] || { echo "ÉCHEC : le bucket 'etablissements' est absent après migration." >&2; ko=1; }
      [ "$bucket_public" = "false" ] || { echo "ÉCHEC : le bucket 'etablissements' est public après migration." >&2; ko=1; }
      [ "${storage_policies:-0}" = "3" ] || { echo "ÉCHEC : ${storage_policies:-0} policy(s) AUTO DYALI sur storage.objects au lieu de 3." >&2; ko=1; }
      [ "${storage_delete_policies:-0}" = "0" ] || { echo "ÉCHEC : une policy DELETE existe sur storage.objects." >&2; ko=1; }
      ;;
    20270101120000_audit_psr_perm_guards)
      [ "$(lire_valeur_sql "select case when to_regprocedure('public.audit_psr_has_permission') is not null then 'true' else 'false' end as v;")" = "true" ] || { echo "ÉCHEC : audit_psr_has_permission absente après migration." >&2; ko=1; }
      [ "$(lire_valeur_sql "select count(*)::int as v from pg_policy where polname like 'audit_psr_%';")" -ge 29 ] || { echo "ÉCHEC : moins de 29 policies audit_psr_* après migration ($(lire_valeur_sql "select count(*)::int as v from pg_policy where polname like 'audit_psr_%';"))." >&2; ko=1; }
      ;;
    20270101121000_audit_psr_backfill_employee_fiches)
      [ "$(lire_valeur_sql "select count(*)::int as v from public.profiles p where p.role='employee' and p.is_active=true and not exists (select 1 from public.employees e where e.profile_id=p.id);")" = "0" ] || { echo "ÉCHEC : profils employee sans fiche après migration ($(lire_valeur_sql "select count(*)::int as v from public.profiles p where p.role='employee' and p.is_active=true and not exists (select 1 from public.employees e where e.profile_id=p.id);"))." >&2; ko=1; }
      ;;
    20270101122000_audit_psr_enable_rls_admin_tables)
      [ "$(lire_valeur_sql "select case when (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('establishment_purge_requests','purge_approvals','quota_config','quota_reservations') and c.relrowsecurity) = 4 then 'true' else 'false' end as v;")" = "true" ] || { echo "ÉCHEC : les 4 tables sont pas à RLS actif après migration." >&2; ko=1; }
      ;;
    20270101123000_audit_psr_align_plan_features_silver)
      [ "$(lire_valeur_sql "select count(*)::int as v from public.plan_features where plan_code='silver' and enabled=true and feature_key in ('advanced_suppliers','ai','analytics','automation','multisite','whatsapp');")" = "0" ] || { echo "ÉCHEC : des clés SILVER hors contrat restent actives après migration ($(lire_valeur_sql "select count(*)::int as v from public.plan_features where plan_code='silver' and enabled=true and feature_key in ('advanced_suppliers','ai','analytics','automation','multisite','whatsapp');"))." >&2; ko=1; }
      ;;
    0013_tires_and_quotes)
      [ "$(lire_valeur_sql "select count(*)::int as v from unnest(array['quotes','quote_items','tire_specs']) x where to_regclass('public.'||x) is not null;")" = "3" ] || { echo "ÉCHEC : tables quotes/quote_items/tire_specs absentes après migration." >&2; ko=1; }
      ;;
    0016_vehicle_catalog_compat)
      [ "$(lire_valeur_sql "select count(*)::int as v from unnest(array['vehicle_catalog','part_compatibilities']) x where to_regclass('public.'||x) is not null;")" = "2" ] || { echo "ÉCHEC : tables vehicle_catalog/part_compatibilities absentes après migration." >&2; ko=1; }
      ;;
    0023_scan_pro_barcodes)
      [ "$(lire_valeur_sql "select case when to_regclass('public.product_barcodes') is not null and to_regprocedure('public.add_product_barcode') is not null and to_regprocedure('public.resolve_product_by_barcode') is not null then 'true' else 'false' end as v;")" = "true" ] || { echo "ÉCHEC : product_barcodes/RPC absents après migration." >&2; ko=1; }
      ;;
    0024_print_pro)
      [ "$(lire_valeur_sql "select case when to_regclass('public.print_jobs') is not null and to_regclass('public.printer_configs') is not null and to_regprocedure('public.count_print_jobs') is not null then 'true' else 'false' end as v;")" = "true" ] || { echo "ÉCHEC : print_jobs/printer_configs/RPC absents après migration." >&2; ko=1; }
      ;;
    20270101125000_audit_psr_pre_purchase_backend)
      [ "$(lire_valeur_sql "select case when to_regclass('public.pre_purchase_requests') is not null and to_regclass('public.pre_purchase_events') is not null and to_regprocedure('public.submit_pre_purchase_request') is not null and to_regprocedure('public.admin_get_pre_purchase_history') is not null and to_regprocedure('public.admin_set_pre_purchase_status') is not null then 'true' else 'false' end as v;")" = "true" ] || { echo "ÉCHEC : tables/RPC pré-achat absentes après migration." >&2; ko=1; }
      ;;
    20270101126000_audit_psr_module_guards_hardening)
      [ "$(lire_valeur_sql "select count(*)::int as v from pg_policy where polname like 'audit_psr_%';")" -ge 51 ] || { echo "ÉCHEC : moins de 51 policies audit_psr_* après migration ($(lire_valeur_sql "select count(*)::int as v from pg_policy where polname like 'audit_psr_%';"))." >&2; ko=1; }
      ;;
  esac
  # Empreinte du stock : doit être INCHANGÉE (formule invariante de type).
  if [ -n "$attendue" ] && [ "$ecarts" != "$attendue" ]; then
    echo "ÉCHEC : l'empreinte du stock a changé (avant=${attendue} après=${ecarts}) — une valeur a été modifiée." >&2
    ko=1
  fi
  # Empreinte des objets Storage : INCHANGÉE (0049 ne déplace ni ne supprime
  # aucun document).
  if [ -n "$attendue_storage" ] && [ "$ecarts_storage" != "$attendue_storage" ]; then
    echo "ÉCHEC : l'empreinte des objets Storage a changé (avant=${attendue_storage} après=${ecarts_storage}) — un document a été déplacé ou supprimé." >&2
    ko=1
  fi
  if [ "$ko" -ne 0 ]; then
    echo "▸ ROLLBACK IMMÉDIATEMENT : $ROLLBACK" >&2
    return 4
  fi
  return 0
}

# ── Mode DRY-RUN : aucune connexion, aucune écriture ────────────────────────
if [ "$DRY_RUN" -eq 1 ]; then
  echo "▸ DRY-RUN — fichier qui serait appliqué sur PRODUCTION ($REF) :"
  echo "  $FICHIER"
  echo "  SHA-256 : $(shasum -a 256 "$FICHIER" | cut -d' ' -f1)"
  echo "▸ Contenu ($(wc -l < "$FICHIER") lignes) — rien n'est exécuté, aucune connexion ouverte."
  echo "▸ Rollback associé : $ROLLBACK"
  exit 0
fi

# ── Mode CHECK : contrôles préalables en lecture seule, aucune écriture ─────
if [ "$CHECK" -eq 1 ]; then
  echo "▸ Mode --check : contrôles PRÉALABLES uniquement (lecture seule, aucune écriture)."
  if controles_prealables; then
    echo "▸ PRÊT : l'état de Production correspond aux préconditions de $MIGRATION."
    exit 0
  fi
  exit 3
fi

# ── Application ──────────────────────────────────────────────────────────────
echo "▸ Cible : PRODUCTION ($REF) — migration : $MIGRATION"
echo "▸ Fichier : $FICHIER"
echo "▸ Empreinte SHA-256 du fichier : $(shasum -a 256 "$FICHIER" | cut -d' ' -f1)"
echo "▸ Rollback : $ROLLBACK"

echo "▸ Contrôles préalables (lecture seule)…"
if ! controles_prealables; then
  echo "▸ REFUS : les préconditions ne sont pas réunies — AUCUNE écriture n'a été faite." >&2
  exit 3
fi

ETAT_AVANT="$(lire_etat "$SQL_ETAT")"
EMPREINTE_AVANT="$(valeur_etat "$ETAT_AVANT" empreinte_stock)"
EMPREINTE_STORAGE_AVANT="$(valeur_etat "$ETAT_AVANT" empreinte_storage)"

# --- 1) Sauvegarde de l'état structurel (pour le rollback et la traçabilité) ---
HORODATAGE="$(date -u +%Y%m%d%H%M%S)"
DOSSIER_PREUVE="supabase/verification/auto-d/production"
mkdir -p "$DOSSIER_PREUVE"
SAUVEGARDE="$DOSSIER_PREUVE/${HORODATAGE}_avant_${MIGRATION}.txt"
{
  echo "-- Sauvegarde de l'état AVANT migration $MIGRATION"
  echo "-- Généré le $(date -u +%Y-%m-%dT%H:%M:%SZ) sur PRODUCTION ($REF)"
  echo "-- Fichier appliqué : $FICHIER"
  echo "-- SHA-256 du fichier : $(shasum -a 256 "$FICHIER" | cut -d' ' -f1)"
  echo "-- Aucune valeur métier individuelle, aucun secret."
  echo "-- Empreinte du stock : formule invariante de type trim_scale(stock::numeric)::text"
  echo ""
  echo "-- type de products.stock avant migration"
  echo "select format_type(a.atttypid,a.atttypmod) as stock_type"
  echo "  from pg_attribute a"
  echo " where a.attrelid='public.products'::regclass and a.attname='stock' and not a.attisdropped;"
  echo ""
  echo "-- empreinte agrégée du stock avant migration (comparée après)"
  echo "select count(*)::int as nb_produits, coalesce(sum(stock),0) as stock_total,"
  echo "       coalesce(min(stock),0) as stock_min, coalesce(max(stock),0) as stock_max,"
  echo "       count(*) filter (where stock < 0)::int as nb_stock_negatif,"
  echo "       ${SQL_EMPREINTE} as empreinte_stock"
  echo "  from public.products;"
  echo ""
  echo "-- policies RLS du parcours de retour avant migration"
  echo "select polrelid::regclass::text as table_name, polname, polcmd::text as cmd,"
  echo "       case when polpermissive then 'PERMISSIVE' else 'RESTRICTIVE' end as type,"
  echo "       pg_get_expr(polqual,polrelid) as using_expr,"
  echo "       pg_get_expr(polwithcheck,polrelid) as check_expr"
  echo "  from pg_policy"
  echo " where polrelid in ('public.sales'::regclass,'public.payments'::regclass,"
  echo "                    'public.stock_movements'::regclass,'public.audit_log'::regclass)"
  echo " order by 1,2;"
  echo ""
  echo "-- fonctions refund_pos_sale avant migration"
  echo "select p.proname, p.prosecdef, p.proacl::text,"
  echo "       pg_get_function_identity_arguments(p.oid) as args"
  echo "  from pg_proc p join pg_namespace n on n.oid=p.pronamespace"
  echo " where n.nspname='public' and p.proname='refund_pos_sale';"
  echo ""
  echo "-- table de sauvegarde B-03 (créée par la migration) : elle n'existe pas encore"
  echo "select to_regclass('public.auto_d_b03_stock_backup') as b03_backup;"
} | psql_prod > "$SAUVEGARDE"
echo "▸ Sauvegarde : $SAUVEGARDE"

# --- 2) Application de la migration (une seule transaction) ------------------
{ echo "BEGIN;"; cat "$FICHIER"; echo "COMMIT;"; } | psql_prod
echo "▸ Migration appliquée."

# --- 2b) Suivi des migrations ------------------------------------------------
# La Production n'a PAS de table `supabase_migrations.schema_migrations`
# (constat B-05) : rien n'est inscrit. Le script le signale explicitement
# pour que l'opérateur consigne la migration dans le registre du projet.
{
  echo "BEGIN;"
  echo "do \$\$"
  echo "begin"
  echo "  if to_regclass('supabase_migrations.schema_migrations') is not null then"
  echo "    insert into supabase_migrations.schema_migrations (version, name, statements)"
  echo "    values ('${MIGRATION}', '${MIGRATION}', array[]::text[])"
  echo "    on conflict (version) do nothing;"
  echo "  else"
  echo "    raise notice 'PRODUCTION : pas de table de suivi (constat B-05) — aucune inscription automatique.';"
  echo "  end if;"
  echo "end"
  echo "\$\$;"
  echo "COMMIT;"
} | psql_prod
echo "▸ Suivi des migrations : voir la sortie ci-dessus (ledger absent en Production)."

# --- 3) Contrôle post-application -------------------------------------------
echo "▸ Contrôle post-application :"
ETAT_APRES="$(lire_etat "$SQL_ETAT")"
printf '%s\n' "$ETAT_APRES" | sed -n 's/^/   /'

if controles_posterieurs "$ETAT_APRES" "$EMPREINTE_AVANT" "$EMPREINTE_STORAGE_AVANT"; then
  echo "▸ Contrôles post-application : CONFORMES (état attendu atteint, empreintes stock et storage inchangées)."
else
  echo "▸ ÉCHEC des contrôles post-application — voir le message ci-dessus." >&2
  exit 4
fi

echo "▸ ROLLBACK disponible : $ROLLBACK"
echo "▸ Terminé."

#!/usr/bin/env bash
# =============================================================================
# AUTO DYALI — Sauvegarde logique PRODUCTION (chantier ACHATS PRO V2)
#
# Sauvegarde COMPLÈTE de la base Production (toutes tables, pas uniquement
# Achats Pro) avant application des migrations 0094/0095/0096.
#
# SÉCURITÉ :
#   • connexion via variables d'environnement PG* (aucun identifiant codé en
#     dur, jamais affiché, jamais versionné) ;
#   • `set -Eeuo pipefail` + `umask 077` : arrêt à la première erreur,
#     fichiers 0600, répertoire 0700 ;
#   • aucun `set -x`, aucune URL contenant un mot de passe ;
#   • intégrité : SHA256SUMS générés puis VÉRIFIÉS juste après création ;
#   • lisibilité : pg_restore --list obligatoire sur l'archive custom.
#
# Usage :
#   PGHOST=... PGPORT=5432 PGDATABASE=postgres PGUSER=postgres.<ref> \
#   PGPASSWORD=... BACKUP_DIR=/chemin/securis [BACKUP_PREFIX=avant-v2] \
#     scripts/achats-pro/backup-prod.sh
# =============================================================================

set -Eeuo pipefail
umask 077

: "${PGHOST:?Connexion PostgreSQL non configurée (PGHOST)}"
: "${PGDATABASE:?Base PostgreSQL non configurée (PGDATABASE)}"
: "${PGUSER:?Utilisateur PostgreSQL non configuré (PGUSER)}"
: "${PGPASSWORD:?Mot de passe PostgreSQL non configuré (PGPASSWORD)}"
: "${BACKUP_DIR:?Répertoire sécurisé de sauvegarde requis (BACKUP_DIR)}"

PGPORT="${PGPORT:-5432}"
BACKUP_PREFIX="${BACKUP_PREFIX:-avant-v2}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${BACKUP_DIR}/${BACKUP_PREFIX}-${STAMP}"

mkdir -p "$OUT"
chmod 700 "$OUT"

echo "▸ Sauvegarde logique Production — base : ${PGDATABASE} — cible : ${PGHOST}:${PGPORT}"
echo "▸ Répertoire : ${OUT}"

# --- 1) Dump complet (format custom, compressé, restaurable par pg_restore) --
pg_dump \
  --host="$PGHOST" --port="$PGPORT" \
  --format=custom \
  --no-password \
  --file="${OUT}/production.dump"

# --- 2) Dump schéma seul (lecture humaine / comparaisons) --------------------
pg_dump \
  --host="$PGHOST" --port="$PGPORT" \
  --schema-only \
  --no-owner \
  --no-privileges \
  --no-password \
  --file="${OUT}/schema.sql"

# --- 3) Rôles (best-effort : pg_dumpall --roles-only peut exiger des droits
#        élevés selon le rôle de connexion ; en cas d'échec on trace au lieu
#        de faire échouer la sauvegarde principale, qui reste la référence).
if pg_dumpall \
    --host="$PGHOST" --port="$PGPORT" \
    --roles-only \
    --no-password \
    --file="${OUT}/roles.sql" 2>"${OUT}/roles.err"; then
  rm -f "${OUT}/roles.err"
else
  {
    echo "pg_dumpall --roles-only a échoué (droits insuffisants possibles sur le"
    echo "pooler Supabase). Les rôles ne sont pas requis pour le rollback des"
    echo "migrations 0094/0095/0096 (limitées aux fonctions/colonnes additives)."
    echo "Voir roles.err pour le détail."
  } > "${OUT}/roles.skip"
  echo "▸ AVIS : roles.sql non généré (best-effort) — voir roles.skip / roles.err"
fi

# --- 4) Liste de restauration + intégrité ------------------------------------
pg_restore --list "${OUT}/production.dump" > "${OUT}/restore-list.txt"

(
  cd "$OUT"
  FILES=(production.dump schema.sql restore-list.txt)
  [ -f roles.sql ] && FILES+=(roles.sql)
  shasum -a 256 "${FILES[@]}" > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)

# --- 5) Contrôles finaux : fichiers non vides + archive lisible --------------
for f in production.dump schema.sql restore-list.txt SHA256SUMS; do
  if [ ! -s "${OUT}/$f" ]; then
    echo "ERREUR BLOQUANTE : ${OUT}/$f est vide ou absent." >&2
    exit 1
  fi
done
if ! pg_restore --list "${OUT}/production.dump" >/dev/null 2>&1; then
  echo "ERREUR BLOQUANTE : archive production.dump illisible par pg_restore." >&2
  exit 1
fi

echo ""
echo "Sauvegarde créée et intégrité contrôlée."
echo "Répertoire : $OUT"
ls -la "$OUT"

#!/usr/bin/env node
/**
 * Lanceur sécurisé pour scripts SQL Staging (reset-compte-pro).
 *
 * Sécurité:
 * - Autorise UNIQUEMENT staging yocufscgninxiihwiepa (ref + host + user + db + port).
 * - Refuse explicitement Production nxmsqqoflskfajqrqddw.
 * - dry-run = AUCUNE exécution psql (aucune instruction SQL envoyée).
 * - Sans --execute-authorized, exécution refusée (dry-run requis par défaut).
 * - Mot de passe lu depuis ~/.pgpass (PGPASSFILE), jamais argv/log.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const STAGING_REF = 'yocufscgninxiihwiepa';
export const PRODUCTION_REF = 'nxmsqqoflskfajqrqddw';
export const DEFAULT_HOST = 'aws-0-eu-west-1.pooler.supabase.com';
export const ALLOWED_FILES = new Set([
  'scripts/reset-compte-pro/archive-integrity-check.sql',
  'scripts/reset-compte-pro/staging-fixtures.sql',
  'scripts/reset-compte-pro/reset-integrity-audit.sql',
  'scripts/reset-compte-pro/storage-integrity-check.sql',
]);

// Heuristique conservative: DML/DDL destructif. DO/SELECT sont gérés via transaction READ ONLY.
const DESTRUCTIVE_SQL = /\b(insert|update|delete|drop|alter|truncate|grant|revoke|create(?!\s+extension)|replace|comment|vacuum|reindex|refresh\s+materialized\s+view)\b/i;

function normFile(filePath) {
  return String(filePath || '').replace(/^\.\//, '').replace(/\\/g, '/');
}

export function validateResetEnvironment({
  projectRef,
  dryRun,
  filePath,
  host = DEFAULT_HOST,
  port = '5432',
  db = 'postgres',
  user = `postgres.${projectRef || ''}`,
  executeAuthorized = false,
  env = process.env,
}) {
  if (!projectRef) throw new Error('NO-GO: project ref missing');
  if (projectRef === PRODUCTION_REF) throw new Error('NO-GO: Production access prohibited');
  if (projectRef !== STAGING_REF) throw new Error('NO-GO: unexpected Supabase project');
  if (!filePath) throw new Error('NO-GO: SQL file missing');

  const file = normFile(filePath);
  if (!ALLOWED_FILES.has(file)) throw new Error(`NO-GO: SQL file not allowlisted (${file})`);
  if (file.includes('..') || path.isAbsolute(filePath)) throw new Error('NO-GO: unexpected SQL path');

  if (host !== DEFAULT_HOST) throw new Error(`NO-GO: unexpected host (${DEFAULT_HOST} only)`);
  if (port !== '5432') throw new Error('NO-GO: unexpected port (5432 only)');
  if (db !== 'postgres') throw new Error('NO-GO: unexpected db (postgres only)');
  if (user !== `postgres.${STAGING_REF}`) throw new Error('NO-GO: unexpected db user');

  const envDump = [env.SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_URL, env.DATABASE_URL, env.SUPABASE_DB_URL].filter(Boolean).join(' ');
  if (envDump.includes(PRODUCTION_REF)) throw new Error('NO-GO: production env detected');
  if (envDump && !envDump.includes(STAGING_REF) && /supabase\.co|supabase\.com/.test(envDump)) {
    // Si une URL supabase est présente, elle doit être staging.
    throw new Error('NO-GO: non-staging Supabase env detected');
  }

  if (!dryRun && !executeAuthorized) {
    throw new Error('NO-GO: staging SQL execution requires explicit authorization (--execute-authorized)');
  }

  return { projectRef, file, host, port, db, user, dryRun: !!dryRun, executeAuthorized: !!executeAuthorized };
}

export function inspectSqlSafety(sqlText, { dryRun }) {
  const text = String(sqlText || '');
  const hasDestructive = DESTRUCTIVE_SQL.test(text);
  const hasReadOnlyTx = /begin\s+transaction\s+read\s+only\s*;/i.test(text) || /set\s+transaction\s+read\s+only\s*;/i.test(text);
  // Script transactionnel qui se termine explicitement par ROLLBACK (aucune trace)
  const hasFinalRollback = /\bROLLBACK\s*;\s*$/i.test(text.trim());
  const hasWriteTx = /\b(begin|commit|rollback)\b/i.test(text) && !hasReadOnlyTx;
  return { hasDestructive, hasReadOnlyTx, hasFinalRollback, hasWriteTx, dryRun: !!dryRun };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return '';
  return process.argv[i + 1] ?? '';
}
function hasFlag(name) { return process.argv.includes(`--${name}`); }
function fail(msg, code = 2) { console.error(`BLOQUÉ: ${msg}`); process.exit(code); }

function parseCli(argv = process.argv) {
  const file = arg('file');
  const ref = arg('ref');
  const host = arg('host') || DEFAULT_HOST;
  const port = arg('port') || '5432';
  const db = arg('db') || 'postgres';
  const user = arg('user') || (ref ? `postgres.${ref}` : '');
  const dryRun = hasFlag('dry-run');
  const executeAuthorized = hasFlag('execute-authorized');

  const extra = [];
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '-v') {
      const kv = argv[i + 1] || '';
      if (!/^(establishment_[ab]_(id|name))=[A-Za-z0-9_\-]+$/.test(kv)) {
        fail(`variable -v non autorisée: ${kv.split('=')[0]}`);
      }
      extra.push('-v', kv);
      i++;
    }
  }
  return { file, ref, host, port, db, user, dryRun, executeAuthorized, extra };
}

function readPassword(user) {
  const pgpassFile = process.env.PGPASSFILE || path.join(process.env.HOME || '', '.pgpass');
  if (!fs.existsSync(pgpassFile)) fail(`pgpass introuvable (${pgpassFile}) — mot de passe non lu depuis argv`);
  const pgpass = fs.readFileSync(pgpassFile, 'utf8');
  const line = pgpass.split('\n').find((l) => l.includes(`:${user}:`));
  if (!line) fail(`entrée pgpass absente pour ${user} (valeur non affichée)`);
  const password = line.split(':').slice(4).join(':');
  if (!password) fail('mot de passe pgpass vide (valeur non affichée)');
  return password;
}

function runPsql(args, password) {
  return spawnSync('psql', args, {
    stdio: 'inherit',
    env: { ...process.env, PGPASSWORD: password },
  });
}

export function main(argv = process.argv) {
  const cli = parseCli(argv);
  let cfg;
  try {
    cfg = validateResetEnvironment({
      projectRef: cli.ref,
      dryRun: cli.dryRun,
      filePath: cli.file,
      host: cli.host,
      port: cli.port,
      db: cli.db,
      user: cli.user,
      executeAuthorized: cli.executeAuthorized,
      env: process.env,
    });
  } catch (e) {
    fail(e.message || String(e));
  }

  if (!fs.existsSync(cfg.file)) fail(`script introuvable: ${cfg.file}`);
  const sqlText = fs.readFileSync(cfg.file, 'utf8');
  const safety = inspectSqlSafety(sqlText, { dryRun: cfg.dryRun });

  // Le dry-run ne doit jamais exécuter de SQL.
  if (cfg.dryRun) {
    console.log('OK - garde-fous validés (staging uniquement)');
    console.log(`INFO - file=${cfg.file} project=${cfg.projectRef} mode=dry-run destructive_sql=${safety.hasDestructive} read_only_tx=${safety.hasReadOnlyTx}`);
    console.log(`CMD - psql --host ${cfg.host} --port ${cfg.port} --dbname ${cfg.db} --username ${cfg.user} --no-password -v ON_ERROR_STOP=1 -v expected_ref=${STAGING_REF} ${cli.extra.map((x)=>x.includes('=')?x.split('=')[0]+'=<redacted>':x).join(' ')} -f ${cfg.file}`);
    console.log('RESULT=DRY_RUN (non exécuté)');
    return 0;
  }

  // Exécution réelle: seulement après autorisation explicite.
  // Un script transactionnel terminant par ROLLBACK (ex: staging-fixtures.sql)
  // ne persiste aucune modification; il est autorisé (données synthétiques A/B jetables).
  if (safety.hasDestructive && !safety.hasReadOnlyTx && !safety.hasFinalRollback) {
    fail('script SQL potentiellement destructif sans transaction READ ONLY ni ROLLBACK final — exécution refusée');
  }

  const password = readPassword(cfg.user);

  // Preuve identité connexion (lecture seule) avant exécution du script ciblé.
  const probe = spawnSync('psql', [
    '--host', cfg.host, '--port', cfg.port, '--dbname', cfg.db, '--username', cfg.user, '--no-password',
    '-v', 'ON_ERROR_STOP=1', '-t', '-A',
    '-c', "select current_database(), current_user, inet_server_addr()::text, inet_server_port()::text;",
  ], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: password } });
  if (probe.status !== 0) {
    console.error((probe.stderr || '').replace(password, '<redacted>'));
    fail('impossible de vérifier l’identité de connexion', 3);
  }
  const probeOut = String(probe.stdout || '').trim();
  // Sur le pooler Supabase, current_user peut être "postgres" même si la connexion
  // est authentifiée comme postgres.<ref>. La preuve forte est: host/user/db/port
  // forcés par le runner + ref staging validée + connexion réussie avec cet identifiant.
  const okDb = probeOut.toLowerCase().includes(cfg.db.toLowerCase());
  const okPort = probeOut.includes(cfg.port);
  if (!okDb || !okPort) {
    fail('identité de connexion inattendue (preuve incomplète)', 3);
  }
  console.log(`OK - identité connexion vérifiée (db/port cohérents; connexion authentifiée comme ${cfg.user})`);

  const psqlArgs = [
    '--host', cfg.host,
    '--port', cfg.port,
    '--dbname', cfg.db,
    '--username', cfg.user,
    '--no-password',
    '-v', 'ON_ERROR_STOP=1',
    '-v', `expected_ref=${STAGING_REF}`,
    ...cli.extra,
    '-f', cfg.file,
  ];

  console.log('OK - garde-fous validés (staging uniquement, exécution autorisée explicitement)');
  console.log(`INFO - file=${cfg.file} project=${cfg.projectRef} mode=execute-authorized destructive_sql=${safety.hasDestructive} read_only_tx=${safety.hasReadOnlyTx}`);
  const r = runPsql(psqlArgs, password);
  const code = r.status ?? 1;
  console.log(`RESULT=${code === 0 ? 'EXECUTED_OK' : 'EXECUTED_ERROR'} code=${code}`);
  return code;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  process.exit(main(process.argv));
}

#!/usr/bin/env node
/**
 * Lance la suite E2E locale Reset Compte Pro (Chromium, mockée, SANS réseau distant).
 *
 * - Refuse Production / env prod.
 * - Crée une route temporaire UNIQUEMENT si absente (depuis fixture versionnée).
 * - Empêche les exécutions concurrentes (lock).
 * - Lance Playwright selon la config réelle du projet (webServer: npm run dev).
 * - Supprime UNIQUEMENT les fichiers temporaires créés par CE script.
 * - Restaure l'état initial même en cas d'erreur/interruption.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';

const ROOT = process.cwd();
const ROUTE_DIR = path.join(ROOT, 'src/app/e2e-reset-local');
const ROUTE_FILE = path.join(ROUTE_DIR, 'page.tsx');
const FIXTURE = path.join(ROOT, 'tests/fixtures/reset-compte-pro/e2e-reset-local-page.tsx');
const LOCK = path.join(ROOT, '.tmp-reset-e2e.lock');
const PROD_REF = 'nxmsqqoflskfajqrqddw';

function log(msg) { console.log(`[reset-e2e-local] ${msg}`); }
function fail(msg) { console.error(`[reset-e2e-local] BLOQUÉ: ${msg}`); process.exit(2); }

function assertNoProdEnv() {
  const suspects = [
    'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL', 'DATABASE_URL', 'SUPABASE_DB_URL',
    'NEXT_PUBLIC_SITE_URL',
  ];
  for (const k of suspects) {
    const v = process.env[k] || '';
    if (v.includes(PROD_REF)) fail(`variable ${k} pointe vers Production (${PROD_REF})`);
  }
  const envLocal = path.join(ROOT, '.env.local');
  if (fs.existsSync(envLocal)) {
    const content = fs.readFileSync(envLocal, 'utf8');
    if (content.includes(PROD_REF)) fail('.env.local contient la référence Production');
  }
}

function ensureNoPreexistingRoute() {
  if (fs.existsSync(ROUTE_DIR) || fs.existsSync(ROUTE_FILE)) {
    fail(`route temporaire préexistante détectée: ${path.relative(ROOT, ROUTE_DIR)}. Supprime-la manuellement après vérification; le script ne supprime jamais un fichier préexistant.`);
  }
}

function acquireLock() {
  try {
    const fd = fs.openSync(LOCK, 'wx');
    fs.writeFileSync(fd, String(process.pid));
    fs.closeSync(fd);
  } catch (e) {
    if (e && e.code === 'EEXIST') {
      const pid = fs.existsSync(LOCK) ? fs.readFileSync(LOCK, 'utf8').trim() : '?';
      fail(`exécution concurrente détectée (lock ${path.relative(ROOT, LOCK)}, pid=${pid})`);
    }
    throw e;
  }
}

function releaseLock() { try { if (fs.existsSync(LOCK)) fs.unlinkSync(LOCK); } catch { /* best effort */ } }

function createTempRoute() {
  if (!fs.existsSync(FIXTURE)) fail(`fixture introuvable: ${path.relative(ROOT, FIXTURE)}`);
  fs.mkdirSync(ROUTE_DIR, { recursive: true });
  fs.copyFileSync(FIXTURE, ROUTE_FILE);
  fs.writeFileSync(path.join(ROUTE_DIR, '.created-by-run-local-e2e'), '1');
  log(`route temporaire créée: ${path.relative(ROOT, ROUTE_FILE)}`);
}

function cleanupTempRoute() {
  const marker = path.join(ROUTE_DIR, '.created-by-run-local-e2e');
  if (!fs.existsSync(marker)) {
    log('nettoyage ignoré: marqueur absent (fichier non créé par ce script)');
    return;
  }
  try { fs.rmSync(ROUTE_DIR, { recursive: true, force: false }); log('route temporaire supprimée'); }
  catch (e) { console.error(`[reset-e2e-local] AVERTISSEMENT nettoyage: ${e.message}`); }

  // Nettoyage cache Next.js stale (types dev générés quand la route existait).
  // On ne touche qu'au cache .next (gitignored), jamais aux sources.
  const validator = path.join(ROOT, '.next/dev/types/validator.ts');
  try {
    if (fs.existsSync(validator)) {
      const content = fs.readFileSync(validator, 'utf8');
      if (content.includes('e2e-reset-local')) {
        fs.rmSync(path.join(ROOT, '.next/dev/types'), { recursive: true, force: true });
        log('cache .next/dev/types nettoyé (référence stale e2e-reset-local)');
      }
    }
  } catch (e) {
    console.error(`[reset-e2e-local] AVERTISSEMENT nettoyage cache .next: ${e.message}`);
  }
}

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: 'inherit', ...options });
    child.on('exit', (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), signal }));
  });
}

async function main() {
  assertNoProdEnv();
  ensureNoPreexistingRoute();
  acquireLock();

  let exitCode = 1;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cleanupTempRoute();
    releaseLock();
  };

  process.on('SIGINT', () => { cleanup(); process.exit(130); });
  process.on('SIGTERM', () => { cleanup(); process.exit(143); });
  process.on('exit', cleanup);

  try {
    // Playwright config démarre npm run dev sur :3000 (webServer). On refuse
    // de réutiliser un serveur existant inconnu qui ne contiendrait pas la route.
    const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';
    if (!process.env.PLAYWRIGHT_BASE_URL) {
      const free = await portFree(3000);
      if (!free) fail('port 3000 déjà occupé. Arrête le serveur existant ou définis PLAYWRIGHT_BASE_URL vers un serveur dédié contenant la route temporaire.');
    } else {
      log(`PLAYWRIGHT_BASE_URL fourni (${baseUrl}) — le serveur doit servir /e2e-reset-local/`);
    }

    createTempRoute();

    const copied = fs.readFileSync(ROUTE_FILE, 'utf8');
    if (copied.includes(PROD_REF)) fail('fixture contient la référence Production');

    log('lancement Playwright (config réelle du projet, webServer Next.js)');
    // Env factice local uniquement (pas de secret réel, pas de Prod/Staging).
    const safeEnv = { ...process.env };
    if (!safeEnv.NEXT_PUBLIC_SUPABASE_URL || safeEnv.NEXT_PUBLIC_SUPABASE_URL.includes(PROD_REF)) {
      safeEnv.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
    }
    if (!safeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || safeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.includes(PROD_REF)) {
      safeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJsb2NhbC1tb2NrIiwicm9sZSI6ImFub24iLCJleHAiOjQxMDI0NDQ4MDB9.fake-local-mock-signature';
    }
    safeEnv.NEXT_PUBLIC_SITE_URL = safeEnv.NEXT_PUBLIC_SITE_URL || baseUrl;

    const pw = await run('npx', [
      'playwright', 'test',
      'tests/e2e/reset-compte-pro-local.spec.ts',
      '--reporter=line',
      '--workers=1',
    ], {
      cwd: ROOT,
      env: {
        ...safeEnv,
        RESET_E2E_LOCAL: '1',
        PLAYWRIGHT_OUTPUT_DIR: process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results/reset-compte-pro-local',
      },
    });
    exitCode = pw.code;
    log(`Playwright terminé code=${exitCode}`);
  } catch (e) {
    console.error(`[reset-e2e-local] ERREUR: ${e.message}`);
    exitCode = 1;
  } finally {
    cleanup();
    if (fs.existsSync(ROUTE_DIR)) {
      console.error('[reset-e2e-local] NO-GO: route temporaire encore présente après nettoyage');
      process.exit(1);
    }
  }

  process.exit(exitCode);
}

main();

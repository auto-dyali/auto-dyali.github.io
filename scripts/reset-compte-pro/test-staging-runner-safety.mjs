import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  validateResetEnvironment,
  inspectSqlSafety,
  STAGING_REF,
  PRODUCTION_REF,
} from './run-staging-sql.mjs';

const RUNNER = path.resolve('scripts/reset-compte-pro/run-staging-sql.mjs');

test('validateResetEnvironment: staging dry-run allowlisté OK', () => {
  const r = validateResetEnvironment({
    projectRef: STAGING_REF,
    dryRun: true,
    filePath: 'scripts/reset-compte-pro/archive-integrity-check.sql',
  });
  assert.equal(r.projectRef, STAGING_REF);
  assert.equal(r.dryRun, true);
});

test('validateResetEnvironment: production refusée', () => {
  assert.throws(() => validateResetEnvironment({
    projectRef: PRODUCTION_REF,
    dryRun: true,
    filePath: 'scripts/reset-compte-pro/archive-integrity-check.sql',
  }), /Production access prohibited/);
});

test('validateResetEnvironment: projet inconnu refusé', () => {
  assert.throws(() => validateResetEnvironment({
    projectRef: 'unknown-project',
    dryRun: true,
    filePath: 'scripts/reset-compte-pro/archive-integrity-check.sql',
  }), /unexpected Supabase project/);
});

test('validateResetEnvironment: exécution sans dry-run et sans autorisation refusée', () => {
  assert.throws(() => validateResetEnvironment({
    projectRef: STAGING_REF,
    dryRun: false,
    executeAuthorized: false,
    filePath: 'scripts/reset-compte-pro/archive-integrity-check.sql',
  }), /explicit authorization/);
});

test('validateResetEnvironment: fichier manquant refusé', () => {
  assert.throws(() => validateResetEnvironment({
    projectRef: STAGING_REF,
    dryRun: true,
    filePath: '',
  }), /SQL file missing/);
});

test('validateResetEnvironment: chemin/fichier non allowlisté refusé', () => {
  assert.throws(() => validateResetEnvironment({
    projectRef: STAGING_REF,
    dryRun: true,
    filePath: 'scripts/reset-compte-pro/test-tenant-isolation.sql',
  }), /not allowlisted/);
});

test('validateResetEnvironment: env production détectée refusée', () => {
  assert.throws(() => validateResetEnvironment({
    projectRef: STAGING_REF,
    dryRun: true,
    filePath: 'scripts/reset-compte-pro/archive-integrity-check.sql',
    env: { SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co` },
  }), /production env detected/);
});

test('inspectSqlSafety: détecte SQL destructif sans READ ONLY', () => {
  const s = inspectSqlSafety('BEGIN; DELETE FROM sales; COMMIT;', { dryRun: false });
  assert.equal(s.hasDestructive, true);
  assert.equal(s.hasReadOnlyTx, false);
});

test('inspectSqlSafety: script READ ONLY accepté en analyse', () => {
  const s = inspectSqlSafety('BEGIN TRANSACTION READ ONLY; SELECT 1; ROLLBACK;', { dryRun: true });
  assert.equal(s.hasReadOnlyTx, true);
});

test('CLI dry-run: ne tente pas psql et retourne DRY_RUN', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reset-runner-'));
  const fakePsql = path.join(tmp, 'psql');
  fs.writeFileSync(fakePsql, '#!/bin/sh\necho SHOULD_NOT_RUN >&2\nexit 99\n');
  fs.chmodSync(fakePsql, 0o755);
  const r = spawnSync(process.execPath, [
    RUNNER,
    '--file', 'scripts/reset-compte-pro/archive-integrity-check.sql',
    '--ref', STAGING_REF,
    '--dry-run',
  ], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, PATH: `${tmp}:${process.env.PATH || ''}` },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /RESULT=DRY_RUN \(non exécuté\)/);
  assert.doesNotMatch(r.stderr + r.stdout, /SHOULD_NOT_RUN/);
});

test('CLI: projet production refusé (code non nul)', () => {
  const r = spawnSync(process.execPath, [
    RUNNER,
    '--file', 'scripts/reset-compte-pro/archive-integrity-check.sql',
    '--ref', PRODUCTION_REF,
    '--dry-run',
  ], { cwd: process.cwd(), encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /Production access prohibited|unexpected Supabase project/);
});

console.log('RESET RUNNER SAFETY: PASS');

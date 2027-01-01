#!/usr/bin/env node
/**
 * Suite automatisée — storage-purge-preflight.mjs
 * Vérifie les garde-fous sans aucun appel HTTP réel (mocks locaux).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts/reset-compte-pro/storage-purge-preflight.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'));
let pass = 0; let fail = 0;
const results = [];

function write(name, obj) {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, JSON.stringify(obj));
  return p;
}

function run(name, { env = {}, args = [], expectExit, expectIncludes = [], expectExcludes = [] }) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  const out = (r.stdout || '') + (r.stderr || '');
  let ok = r.status === expectExit;
  for (const s of expectIncludes) if (!out.includes(s)) ok = false;
  for (const s of expectExcludes) if (out.includes(s)) ok = false;
  if (ok) { pass++; results.push({ name, ok: true, exit: r.status }); console.log(`PASS ${name} (exit=${r.status})`); }
  else { fail++; results.push({ name, ok: false, exit: r.status, expectExit }); console.log(`FAIL ${name} (exit=${r.status} expect=${expectExit})`); console.log(out); }
  return out;
}

const baseEnv = {
  STORAGE_PURGE_PROJECT_REF: 'yocufscgninxiihwiepa',
  SUPABASE_URL: 'https://yocufscgninxiihwiepa.supabase.co',
  STORAGE_PURGE_SECRET: 'fake-secret-local-test',
};

const okEmpty = { dry_run: true, retention_minutes: 60, counts: { physique: 0, metadonnee: 0 }, candidats: [], supprimés_physique: [], marqués_métadonnée: [], erreurs: [] };
const okOneA = { ...okEmpty, counts: { physique: 1, metadonnee: 0 }, candidats: [{ type: 'physique', path: 'aaaaaaaa-0000-0000-0000-000000000001/factures/f.pdf', establishment_id: 'aaaaaaaa-0000-0000-0000-000000000001', size_bytes: 10, created_at: '2026-01-01T00:00:00Z' }] };
const okTwo = { ...okEmpty, counts: { physique: 2, metadonnee: 0 }, candidats: [
  { type: 'physique', path: 'aaaaaaaa-0000-0000-0000-000000000001/factures/a.pdf', establishment_id: 'aaaaaaaa-0000-0000-0000-000000000001', size_bytes: 10, created_at: '2026-01-01T00:00:00Z' },
  { type: 'physique', path: 'bbbbbbbb-0000-0000-0000-000000000001/factures/b.pdf', establishment_id: 'bbbbbbbb-0000-0000-0000-000000000001', size_bytes: 10, created_at: '2026-01-01T00:00:00Z' },
] };

run('missing_vars', { args: ['--check-only'], expectExit: 2, expectIncludes: ['RESULT=BLOCKED'] });
run('prod_ref', { env: { STORAGE_PURGE_PROJECT_REF: 'nxmsqqoflskfajqrqddw', SUPABASE_URL: 'https://nxmsqqoflskfajqrqddw.supabase.co', STORAGE_PURGE_SECRET: 'x' }, args: ['--check-only'], expectExit: 2, expectIncludes: ['PRODUCTION'] });
run('unexpected_url', { env: { ...baseEnv, SUPABASE_URL: 'https://evil.example.com' }, args: ['--check-only'], expectExit: 2, expectIncludes: ['host inattendu'] });
run('secret_absent', { env: { STORAGE_PURGE_PROJECT_REF: baseEnv.STORAGE_PURGE_PROJECT_REF, SUPABASE_URL: baseEnv.SUPABASE_URL }, args: ['--check-only'], expectExit: 2, expectIncludes: ['STORAGE_PURGE_SECRET manquant'] });
run('mock_arg_missing', { env: baseEnv, args: ['--mock-response'], expectExit: 2, expectIncludes: ['INVALID_MOCK_ARG'] });
run('mock_file_missing', { env: baseEnv, args: ['--mock-response', path.join(tmp, 'nope.json')], expectExit: 2, expectIncludes: ['INVALID_MOCK_ARG'] });

const invalidJson = path.join(tmp, 'invalid.json'); fs.writeFileSync(invalidJson, '{not json');
run('invalid_json', { env: baseEnv, args: ['--mock-response', invalidJson], expectExit: 7, expectIncludes: ['INVALID_RESPONSE', 'aucun appel HTTP'] });

run('ambiguous_no_owner', { env: baseEnv, args: ['--mock-response', write('amb.json', { ...okEmpty, counts: { physique: 1, metadonnee: 0 }, candidats: [{ type: 'physique', path: 'somewhere/file.pdf', establishment_id: null, size_bytes: 1, created_at: '2026-01-01T00:00:00Z' }] })], expectExit: 4, expectIncludes: ['BLOCKED_AMBIGU'] });
run('incoherent_path_estab', { env: baseEnv, args: ['--mock-response', write('inc.json', { ...okEmpty, counts: { physique: 1, metadonnee: 0 }, candidats: [{ type: 'physique', path: 'bbbbbbbb-0000-0000-0000-000000000001/f.pdf', establishment_id: 'aaaaaaaa-0000-0000-0000-000000000001', size_bytes: 1, created_at: '2026-01-01T00:00:00Z' }] })], expectExit: 4, expectIncludes: ['BLOCKED_AMBIGU'] });
run('shared_duplicate', { env: baseEnv, args: ['--mock-response', write('dup.json', { ...okEmpty, counts: { physique: 2, metadonnee: 0 }, candidats: [okOneA.candidats[0], okOneA.candidats[0]] })], expectExit: 5, expectIncludes: ['BLOCKED_SHARED_SUSPECT'] });
run('partial_response', { env: baseEnv, args: ['--mock-response', write('partial.json', { dry_run: true, counts: { physique: 1, metadonnee: 0 }, candidats: [okOneA.candidats[0]] })], expectExit: 7, expectIncludes: ['INVALID_SHAPE'] });
run('http_error_504', { env: baseEnv, args: ['--mock-response', write('504.json', { __mock_http_status: 504, dry_run: true, ok: false, error: 'TIMEOUT' })], expectExit: 3, expectIncludes: ['HTTP_ERROR'] });
run('dry_run_false_rejected', { env: baseEnv, args: ['--mock-response', write('false.json', { ...okEmpty, dry_run: false })], expectExit: 8, expectIncludes: ['UNEXPECTED_RESPONSE'] });
run('unexpected_effect', { env: baseEnv, args: ['--mock-response', write('effect.json', { ...okEmpty, supprimés_physique: ['x'] })], expectExit: 8, expectIncludes: ['UNEXPECTED_EFFECT'] });

const outA = run('valid_candidate_A', { env: baseEnv, args: ['--mock-response', write('a.json', okOneA)], expectExit: 0, expectIncludes: ['DRY_RUN_OK_CANDIDATES_REVIEW_REQUIRED', 'aucun appel HTTP'], expectExcludes: ['fake-secret-local-test'] });
run('valid_two_independent', { env: baseEnv, args: ['--mock-response', write('two.json', okTwo)], expectExit: 0, expectIncludes: ['DRY_RUN_OK_CANDIDATES_REVIEW_REQUIRED'] });
run('zero_candidates', { env: baseEnv, args: ['--mock-response', write('empty.json', okEmpty)], expectExit: 0, expectIncludes: ['DRY_RUN_OK_NO_CANDIDATES'] });

console.log(`\nRESULT pass=${pass} fail=${fail} total=${pass + fail}`);
process.exit(fail > 0 ? 1 : 0);

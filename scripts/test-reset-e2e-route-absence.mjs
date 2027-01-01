import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();

test('route e2e-reset-local absente des sources de livraison', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/e2e-reset-local')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/app/__e2e-reset-local')), false);
});

test('le garde check-no-e2e-route passe', () => {
  const r = spawnSync(process.execPath, ['scripts/reset-compte-pro/check-no-e2e-route.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

#!/usr/bin/env node
/**
 * Garde livraison: la route E2E locale temporaire ne doit JAMAIS être présente
 * dans les sources de livraison / build.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const forbidden = [
  'src/app/e2e-reset-local',
  'src/app/__e2e-reset-local',
];
let bad = [];
for (const rel of forbidden) {
  const abs = path.join(ROOT, rel);
  if (fs.existsSync(abs)) bad.push(rel);
}

// Vérifie aussi qu'aucune route app ne référence le harnais
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else if (/\.(tsx?|jsx?)$/.test(ent.name)) out.push(p);
  }
  return out;
}
for (const f of walk(path.join(ROOT, 'src/app'))) {
  const rel = path.relative(ROOT, f).replaceAll('\\', '/');
  if (rel.includes('e2e-reset-local')) bad.push(rel);
}

if (bad.length > 0) {
  console.error('NO-GO : route/fichier E2E locale présent dans le build/livraison.');
  for (const b of [...new Set(bad)]) console.error(` - ${b}`);
  process.exit(1);
}
console.log('OK: aucune route E2E locale présente dans les sources de livraison.');

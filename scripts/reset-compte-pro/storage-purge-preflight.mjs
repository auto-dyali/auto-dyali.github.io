#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
/**
 * Preflight purge Storage (orphelins) — Staging uniquement.
 *
 * N'exécute AUCUNE suppression physique par défaut.
 * - Vérifie l'identité projet (doit être yocufscgninxiihwiepa).
 * - Vérifie la présence des variables requises (sans afficher les valeurs).
 * - Appelle purge-storage-orphans en dry_run=true si autorisé.
 * - Contrôle le rapport (ambigus/partagés/propriété établissement).
 *
 * Variables (valeurs jamais affichées) :
 *   STORAGE_PURGE_PROJECT_REF   doit valoir yocufscgninxiihwiepa
 *   STORAGE_PURGE_SECRET        secret dédié (x-purge-secret)
 *   SUPABASE_URL                URL Supabase staging (doit contenir la ref staging)
 *
 * Options CLI :
 *   --dry-run        (défaut) appelle l'edge function avec dry_run=true
 *   --check-only     ne fait aucun appel HTTP, vérifie seulement env/identité
 *   --retention=60   minutes (défaut 60)
 *   --limit=200      limite audit (défaut 200)
 */

const args = new Set(process.argv.slice(2));
const getArg = (name, def) => {
  const eq = process.argv.find((x) => x.startsWith(`--${name}=`));
  if (eq) return eq.split('=').slice(1).join('=');
  const i = process.argv.indexOf(`--${name}`);
  if (i !== -1) return process.argv[i + 1] ?? def;
  return def;
};

const STAGING_REF = 'yocufscgninxiihwiepa';
const PROD_REF = 'nxmsqqoflskfajqrqddw';
const EXPECTED_HOST = `${STAGING_REF}.supabase.co`;
const checkOnly = args.has('--check-only');
const wantDryRun = !args.has('--no-dry-run'); // default true
const retention = Number(getArg('retention', '60'));
const limit = Number(getArg('limit', '200'));
const mockResponseFile = getArg('mock-response', ''); // test local uniquement, aucun HTTP
const mockMode = process.argv.includes('--mock-response') || process.argv.some(a=>a.startsWith('--mock-response='));
if (mockMode && !mockResponseFile) {
  console.log('BLOQUÉ - --mock-response présent mais chemin manquant/invalide');
  console.log('RESULT=INVALID_MOCK_ARG');
  process.exit(2);
}
if (mockMode && !fs.existsSync(mockResponseFile)) {
  console.log(`BLOQUÉ - fichier mock introuvable: ${path.basename(mockResponseFile)}`);
  console.log('RESULT=INVALID_MOCK_ARG');
  process.exit(2);
}

const env = process.env;
const projectRef = env.STORAGE_PURGE_PROJECT_REF || '';
const secret = env.STORAGE_PURGE_SECRET || '';
const supabaseUrl = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim();

function ok(msg) { console.log(`OK  - ${msg}`); }
function bad(msg) { console.log(`BLOQUÉ - ${msg}`); }
function info(msg) { console.log(`INFO - ${msg}`); }

let blocked = false;

console.log('== Preflight purge-storage-orphans (Staging) ==');
if (projectRef === STAGING_REF) ok('STORAGE_PURGE_PROJECT_REF = staging attendu');
else { bad(`STORAGE_PURGE_PROJECT_REF manquant ou invalide (attendu: ${STAGING_REF})`); blocked = true; }

let parsedUrl = null;
try { parsedUrl = supabaseUrl ? new URL(supabaseUrl) : null; } catch { parsedUrl = null; }
const host = parsedUrl?.hostname || '';
if (!supabaseUrl) {
  bad('SUPABASE_URL manquant');
  blocked = true;
} else if (!parsedUrl || !['https:', 'http:'].includes(parsedUrl.protocol)) {
  bad('SUPABASE_URL invalide');
  blocked = true;
} else if (host === EXPECTED_HOST) {
  ok('SUPABASE_URL host staging attendu');
} else if (host.includes(PROD_REF) || supabaseUrl.includes(PROD_REF)) {
  bad('SUPABASE_URL pointe vers PRODUCTION (interdit)');
  blocked = true;
} else {
  bad(`SUPABASE_URL host inattendu (attendu ${EXPECTED_HOST})`);
  blocked = true;
}

if (secret) ok('STORAGE_PURGE_SECRET présent (valeur masquée)');
else { bad('STORAGE_PURGE_SECRET manquant (valeur masquée)'); blocked = true; }

info(`mode=${checkOnly ? 'check-only' : 'dry-run-http'} retention_minutes=${retention} limit=${limit}`);
info('Aucune suppression physique ne sera demandée (dry_run=true).');

if (checkOnly) {
  console.log(blocked ? 'RESULT=BLOCKED' : 'RESULT=READY_FOR_DRY_RUN');
  process.exit(blocked ? 2 : 0);
}

if (blocked) {
  console.log('RESULT=BLOCKED (préconditions non remplies, aucun appel HTTP)');
  process.exit(2);
}

const endpoint = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/purge-storage-orphans`;
info(`endpoint=${endpoint.replace(STAGING_REF, '<staging-ref>')}`);

const body = { dry_run: true, retention_minutes: retention, limit }; // TOUJOURS dry_run=true
try {
  let status = 200;
  let json = null;
  if (mockResponseFile) {
    info(`mock-response local utilisé (${path.basename(mockResponseFile)}) — aucun appel HTTP`);
    const raw = fs.readFileSync(mockResponseFile, 'utf8');
    try { json = JSON.parse(raw); } catch { json = null; }
    status = Number(json?.__mock_http_status ?? 200);
  } else {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-purge-secret': secret,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    try { json = JSON.parse(text); } catch { json = null; }
    status = res.status;
  }

  console.log(`HTTP_STATUS=${status}`);
  if (!json || typeof json !== 'object') {
    bad('réponse Edge invalide/non-JSON');
    console.log('RESULT=INVALID_RESPONSE');
    process.exit(7);
  }
  if (status < 200 || status >= 300) {
    bad(`appel dry-run refusé/erreur (status ${status})`);
    console.log('REPONSE=' + JSON.stringify({ ok: json.ok ?? null, error: json.error ?? null, message: json.message ?? null }));
    console.log('RESULT=HTTP_ERROR');
    process.exit(3);
  }

  // Validation de forme
  if (json.dry_run !== true) {
    bad('réponse inattendue: dry_run != true (purge réelle non autorisée)');
    console.log('RESULT=UNEXPECTED_RESPONSE');
    process.exit(8);
  }
  const counts = json.counts || {};
  const candidats = Array.isArray(json.candidats) ? json.candidats : null;
  const supprPhys = Array.isArray(json.supprimés_physique) ? json.supprimés_physique : null;
  const marqueMeta = Array.isArray(json.marqués_métadonnée) ? json.marqués_métadonnée : null;
  if (!candidats || !supprPhys || !marqueMeta || typeof counts !== 'object') {
    bad('réponse Edge incomplète/forme inattendue');
    console.log('RESULT=INVALID_SHAPE');
    process.exit(7);
  }
  if (supprPhys.length > 0 || marqueMeta.length > 0) {
    bad('le dry-run rapporte des suppressions/marquages effectifs (inattendu)');
    console.log('RESULT=UNEXPECTED_EFFECT');
    process.exit(8);
  }

  ok(`dry_run=true candidats_physique=${counts.physique ?? '?'} candidats_metadonne=${counts.metadonnee ?? '?'}`);

  // Ambiguïté/propriété : signaler tout candidat sans establishment_id ou hors préfixe
  const ambigus = candidats.filter((c) => !c || !c.establishment_id || !c.path || !String(c.path).startsWith(String(c.establishment_id)));
  if (ambigus.length > 0) {
    bad(`candidats ambigus/propriété non prouvée=${ambigus.length} (PURGE INTERDITE)`);
    for (const c of ambigus.slice(0, 10)) {
      console.log(` - AMBIGU type=${c?.type ?? '?'} path=${c?.path ?? '?'} establishment_id=${c?.establishment_id ?? 'null'}`);
    }
    console.log('RESULT=BLOCKED_AMBIGU');
    process.exit(4);
  }
  ok('Aucun candidat ambigu détecté (chemin préfixé par establishment_id)');

  // Partagés/dupliqués suspects
  const byPath = new Map();
  for (const c of candidats) byPath.set(c.path, (byPath.get(c.path) || 0) + 1);
  const dup = [...byPath.entries()].filter(([, n]) => n > 1);
  if (dup.length > 0) {
    bad(`chemins dupliqués suspects=${dup.length} (PURGE INTERDITE)`);
    console.log('RESULT=BLOCKED_SHARED_SUSPECT');
    process.exit(5);
  }
  ok('Aucun chemin dupliqué suspect');

  console.log('RÉSUMÉ_SAFE=' + JSON.stringify({
    dry_run: json.dry_run,
    retention_minutes: json.retention_minutes,
    counts,
    candidats: candidats.length,
    supprimés_physique: supprPhys.length,
    marqués_métadonnée: marqueMeta.length,
    erreurs: Array.isArray(json.erreurs) ? json.erreurs.length : null,
  }));
  if (candidats.length === 0) {
    console.log('RESULT=DRY_RUN_OK_NO_CANDIDATES (aucun candidat; ce n\'est PAS une validation de purge physique)');
  } else {
    console.log('RESULT=DRY_RUN_OK_CANDIDATES_REVIEW_REQUIRED (aucune suppression effectuée)');
  }
  process.exit(0);
} catch (e) {
  bad(`erreur réseau/appel: ${(e && e.message) || 'inconnue'}`);
  console.log('RESULT=NETWORK_ERROR');
  process.exit(6);
}

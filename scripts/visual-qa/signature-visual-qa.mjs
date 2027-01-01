#!/usr/bin/env node
/**
 * QA VISUEL — AUTO DYALI SIGNATURE « OBSIDIAN & CHAMPAGNE »
 *
 * Outil reproductible de preuves visuelles : lance Next.js en local (env factice),
 *mocke Supabase (auth/rest/rpc) SANS AUCUN appel distant (allowlist localhost),
 * injecte une session par scénario et capture des screenshots réels Chromium :
 *   splash, connexion (desktop/tablette/mobile), dashboard Pro (sidebar ouverte/réduite,
 *   mobile), Super Admin, Employé, Point de Vente (préservation), thème dynamique.
 *
 * Usage : node scripts/visual-qa/signature-visual-qa.mjs [--port 3217] [--keep-server]
 * Sortie : docs/signature-obsidian-champagne/preuves/*.png + résumé PASS/FAIL.
 *
 * Sécurité : aucun secret, aucune connexion Staging/Production, réseau externe bloqué.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from '@playwright/test';

const ROOT = process.cwd();
const PORT = Number(process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : 3217);
const BASE = `http://localhost:${PORT}`;
const OUT = path.join(ROOT, 'docs/signature-obsidian-champagne/preuves');
const PROD_REF = 'nxmsqqoflskfajqrqddw';

fs.mkdirSync(OUT, { recursive: true });

function log(...a) { console.log('[signature-qa]', ...a); }
function fail(msg) { console.error('[signature-qa] BLOQUÉ:', msg); process.exit(2); }

// ---------------------------------------------------------------- guards env
const envDump = [process.env.SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.DATABASE_URL].filter(Boolean).join(' ');
if (envDump.includes(PROD_REF)) fail('variable d\'environnement pointant vers Production');

// ---------------------------------------------------------------- serveur
function waitForHttp(url, timeoutMs = 180000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(url, (res) => { res.resume(); if (res.statusCode && res.statusCode < 500) return resolve(res.statusCode); if (Date.now() - started > timeoutMs) return reject(new Error('timeout serveur')); setTimeout(tick, 1000); });
      req.on('error', () => { if (Date.now() - started > timeoutMs) return reject(new Error('timeout attente serveur')); setTimeout(tick, 1000); });
      req.setTimeout(5000, () => req.destroy());
    };
    tick();
  });
}

// ---------------------------------------------------------------- mocks
const USERS = {
  manager: { id: 'qa-manager-id', email: 'qa.manager@local.test' },
  saas_admin: { id: 'qa-sa-id', email: 'qa.sa@local.test' },
  employee: { id: 'qa-employee-id', email: 'qa.employee@local.test' },
  caissier: { id: 'qa-caissier-id', email: 'qa.caissier@local.test' },
};

function makeSession(role) {
  const u = USERS[role] ?? USERS.manager;
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: 'qa-fake-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'qa-fake-refresh-token',
    user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, phone: '', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  };
}

function profileRow(role) {
  const u = USERS[role] ?? USERS.manager;
  const roleMap = { manager: 'manager', saas_admin: 'saas_admin', employee: 'employee', caissier: 'caissier' };
  return {
    id: u.id,
    role: roleMap[role] ?? 'manager',
    full_name: role === 'saas_admin' ? 'Super Admin QA' : role === 'employee' ? 'Employé QA' : 'Manager QA',
    establishment_id: null,
    establishment_name: 'Garage Signature QA',
    is_active: true,
    must_change_password: false,
  };
}

async function installMocks(page, { role = 'manager', theme = null } = {}) {
  // Allowlist réseau stricte : localhost uniquement ; tout le reste est bloqué + enregistré.
  const blocked = [];
  await page.context().route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return route.fallback();
    let u; try { u = new URL(url); } catch { return route.abort(); }
    const ok = ['localhost', '127.0.0.1', '::1'].includes(u.hostname) && ['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol);
    if (!ok) { blocked.push(`${route.request().method()} ${url}`); return route.abort('blockedbyclient'); }
    return route.fallback();
  });

  await page.route('**/auth/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const session = makeSession(role);
    const url = req.url();
    if (url.includes('/user')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session.user) });
    if (url.includes('/logout')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    if (url.includes('/settings')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ external: {}, disable_signup: false, mailer_autoconfirm: true }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session) });
  });

  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' } });
    const url = req.url();
    const accept = req.headers()['accept'] || '';
    const objectFormat = accept.includes('application/vnd.pgrst.object+json');
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });

    if (url.includes('/rpc/')) {
      const name = (url.split('/rpc/')[1] || '').split('?')[0];
      if (name === 'get_my_profile') return json([profileRow(role)]);
      if (name === 'get_my_security_state') return json({ must_change_password: false, is_active: true, establishment_is_active: true, establishment_suspended_at: null });
      if (name === 'get_theme_settings') return json(theme); // null => défauts SIGNATURE
      if (name === 'is_saas_admin') return json(role === 'saas_admin');
      if (name === 'resolve_login_email') return json('qa.manager@local.test');
      return json(null);
    }
    if (url.includes('/profiles')) return json(objectFormat ? profileRow(role) : [profileRow(role)]);
    return json(objectFormat ? null : []);
  });

  await page.addInitScript((session) => {
    // Contrat Supabase v2 (storage key dérivé de http://127.0.0.1:54321 => sb-127-auth-token)
    for (const key of ['sb-127-auth-token', 'sb-127.0.0.1-auth-token', 'sb-localhost-auth-token', 'sb-local-auth-token', 'sb-127.0.0.1:54321-auth-token']) {
      localStorage.setItem(key, JSON.stringify(session));
    }
    // Sérialise les locks (évite le deadlock navigator.locks en test isolé) — sécurité inchangée.
    const fakeLocks = {
      request: async (_name, _opts, cb) => {
        const callback = typeof _opts === 'function' ? _opts : cb;
        const options = typeof _opts === 'function' ? {} : _opts;
        if (!callback) return undefined;
        return await callback({ name: _name, mode: options?.mode ?? 'exclusive' });
      },
      query: async () => ({ held: [], pending: [] }),
    };
    try { Object.defineProperty(navigator, 'locks', { value: fakeLocks, configurable: true, writable: true }); } catch { /* ignore */ }
  }, makeSession(role));

  return { blocked };
}

// ---------------------------------------------------------------- scénarios
const results = [];
function record(name, ok, detail = '') { results.push({ name, ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' :: ' + detail : ''}`); }

async function shoot(page, file, opts = {}) {
  await page.screenshot({ path: path.join(OUT, file), fullPage: opts.fullPage ?? false, ...opts });
  log('capture:', file);
}

async function main() {
  // Démarrage Next.js (env factice local uniquement)
  log(`démarrage next dev sur ${BASE}...`);
  const nextProc = spawn('npx', ['next', 'dev', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(PORT),
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJsb2NhbC1tb2NrIiwicm9sZSI6ImFub24iLCJleHAiOjQxMDI0NDQ4MDB9.fake-local-mock-signature',
      NEXT_PUBLIC_SITE_URL: BASE,
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  let nextLog = '';
  nextProc.stdout.on('data', (d) => { nextLog += d.toString(); });
  nextProc.stderr.on('data', (d) => { nextLog += d.toString(); });

  const cleanup = () => { try { nextProc.kill('SIGTERM'); } catch { /* ignore */ } };
  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(130); });

  try {
    await waitForHttp(`http://127.0.0.1:${PORT}/connexion/`);
    log('serveur prêt');

    const browser = await chromium.launch({ headless: true });

    // --- 1. Splash (public) : capture rapide avant la redirection /connexion
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'manager' });
      await page.goto(`${BASE}/`, { waitUntil: 'commit', timeout: 30000 });
      await page.waitForTimeout(900);
      await shoot(page, '01-splash-desktop.png');
      record('splash desktop', blocked.length === 0, `bloqués=${blocked.length}`);
      await ctx.close();
    }

    // --- 2. Connexion : desktop / tablette / mobile
    for (const vp of [{ n: 'desktop', w: 1280, h: 800 }, { n: 'tablette', w: 768, h: 1024 }, { n: 'mobile', w: 390, h: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'manager' });
      await page.goto(`${BASE}/connexion/`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(600);
      await shoot(page, `02-connexion-${vp.n}.png`, { fullPage: vp.n !== 'desktop' });
      const overflow = await page.evaluate(() => Math.max(0, (document.scrollingElement || document.documentElement).scrollWidth - window.innerWidth));
      record(`connexion ${vp.n} (${vp.w}x${vp.h})`, overflow <= 2 && blocked.length === 0, `débordement=${overflow}px bloqués=${blocked.length}`);
      await ctx.close();
    }

    // --- 3. Dashboard Pro (manager) : sidebar ouverte, réduite, mobile
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'manager' });
      await page.goto(`${BASE}/tableau-de-bord/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1500);
      await shoot(page, '03-dashboard-pro-sidebar-ouverte.png', { fullPage: false });
      // thème par défaut SIGNATURE appliqué ?
      const defaultTheme = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-sidebar-bg').trim());
      record('dashboard Pro (sidebar ouverte)', blocked.length === 0, `bloqués=${blocked.length}`);
      record('thème défaut SIGNATURE (--theme-sidebar-bg=#1c2421)', defaultTheme.toLowerCase() === '#1c2421', `valeur=${defaultTheme}`);
      // sidebar réduite
      const toggle = page.getByRole('button', { name: /Réduire le menu/i }).first();
      if (await toggle.count()) {
        await toggle.click();
        await page.waitForTimeout(600);
        await shoot(page, '04-dashboard-pro-sidebar-reduite.png');
        record('dashboard Pro (sidebar réduite)', true);
      } else {
        record('dashboard Pro (sidebar réduite)', false, 'bouton toggle introuvable');
      }
      await ctx.close();
    }
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'manager' });
      await page.goto(`${BASE}/tableau-de-bord/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1500);
      await shoot(page, '05-dashboard-pro-mobile.png');
      const overflow = await page.evaluate(() => Math.max(0, (document.scrollingElement || document.documentElement).scrollWidth - window.innerWidth));
      record('dashboard Pro mobile (390x844)', overflow <= 40 && blocked.length === 0, `débordement=${overflow}px bloqués=${blocked.length}`);
      await ctx.close();
    }

    // --- 4. Super Admin (identité institutionnelle acier + sélecteur Clair/Sombre)
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'saas_admin' });
      await page.goto(`${BASE}/super-admin/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1500);
      await shoot(page, '06-super-admin.png');
      const saTheme = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-sidebar-bg').trim());
      record('Super Admin (thème institutionnel acier #151d23 appliqué)', saTheme.toLowerCase() === '#151d23', `--theme-sidebar-bg(root)=${saTheme}`);
      record('Super Admin rendu', blocked.length === 0, `bloqués=${blocked.length}`);

      // Exigence 2 — sélecteur Clair/Sombre visible dans le header + mémorisation.
      const toggle = page.getByRole('button', { name: /Passer en mode clair|Passer en mode sombre/i }).first();
      const toggleVisible = await toggle.isVisible().catch(() => false);
      record('Super Admin (sélecteur Clair/Sombre visible dans le Header)', toggleVisible);
      if (toggleVisible) {
        const bgAvant = await page.evaluate(() => getComputedStyle(document.querySelector('.ad-sa-shell')).backgroundColor);
        await toggle.click(); // sombre -> clair
        await page.waitForTimeout(500);
        const modeApres = await page.evaluate(() => document.querySelector('.ad-sa-shell')?.getAttribute('data-sa-mode'));
        const bgApres = await page.evaluate(() => getComputedStyle(document.querySelector('.ad-sa-shell')).backgroundColor);
        const saved = await page.evaluate(() => localStorage.getItem('auto-dyali-sa-affichage'));
        await shoot(page, '06b-super-admin-mode-clair.png');
        record('Super Admin (bascule vers mode clair appliquée)', modeApres === 'clair' && bgApres === 'rgb(244, 241, 234)', `data-sa-mode=${modeApres} bg=${bgApres} (avant=${bgAvant})`);
        record('Super Admin (choix mémorisé en localStorage)', saved === 'clair', `auto-dyali-sa-affichage=${saved}`);
        // Mémorisation après rechargement de la page.
        await page.reload({ waitUntil: 'networkidle', timeout: 45000 });
        await page.waitForTimeout(1200);
        const modeReload = await page.evaluate(() => document.querySelector('.ad-sa-shell')?.getAttribute('data-sa-mode'));
        record('Super Admin (mode clair conservé après rechargement)', modeReload === 'clair', `data-sa-mode=${modeReload}`);
        // Retour en sombre pour propreté.
        await page.getByRole('button', { name: /Passer en mode sombre/i }).first().click().catch(() => {});
        await page.waitForTimeout(300);
      }
      await ctx.close();
    }

    // --- 4bis. Exigence 1 — couleurs personnalisées Super Admin répercutées (thème super_admin personnalisé)
    {
      const customSaTheme = {
        theme_name: 'qa-sa-custom', mode: 'sombre',
        background_color: '#201414', background_image_url: null, background_texture: 'none',
        background_texture_color: '#c6aa78', background_texture_opacity: 0.08,
        background_image_position: 'center', background_image_size: 'cover', background_image_opacity: 1,
        logo_url: null, logo_size: 100, logo_position: 'left',
        sidebar_image_url: null, sidebar_image_opacity: 0.25, sidebar_image_position: 'center',
        card_background_image_url: null, card_background_opacity: 0.15,
        sidebar_bg_color: '#3a1f1f', sidebar_text_color: '#e8d5d5', sidebar_icon_color: '#d5a0a0', sidebar_selected_color: '#e0b0b0',
        header_bg_color: '#2a1616', header_text_color: '#f0e0e0',
        card_bg_color: '#332020', card_border_color: '#4d3333',
        button_primary_color: '#b06060', button_secondary_color: '#3d2a2a',
        text_color: '#f0e0e0', title_color: '#e8b0b0', border_color: '#4d3333', separator_color: '#3d2a2a',
        shadow_color: 'rgba(0,0,0,0.3)', notification_color: '#d5a0a0', status_color: '#d6a34d', accent_color: '#e0b0b0',
      };
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'saas_admin', theme: customSaTheme });
      await page.goto(`${BASE}/super-admin/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1800);
      const saSidebar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-sidebar-bg').trim());
      const saBg = await page.evaluate(() => getComputedStyle(document.querySelector('.ad-sa-shell')).backgroundColor);
      await shoot(page, '06c-super-admin-theme-personnalise.png');
      record('Super Admin (couleurs personnalisées répercutées — sidebar #3a1f1f)', saSidebar.toLowerCase() === '#3a1f1f', `--theme-sidebar-bg=${saSidebar}`);
      record('Super Admin (couleurs personnalisées répercutées — fond shell #201414)', saBg === 'rgb(32, 20, 20)', `bg shell=${saBg}`);
      record('Super Admin thème personnalisé (zéro appel externe)', blocked.length === 0, `bloqués=${blocked.length}`);
      await ctx.close();
    }

    // --- 5. Employé
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'employee' });
      await page.goto(`${BASE}/employe/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1500);
      await shoot(page, '07-employe.png');
      record('Employé', blocked.length === 0, `bloqués=${blocked.length}`);
      await ctx.close();
    }

    // --- 6. Point de Vente (préservation) + preuve styles POS intacts
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'caissier' });
      await page.goto(`${BASE}/tableau-de-bord/point-de-vente/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1800);
      await shoot(page, '08-point-de-vente.png');
      // Preuve : les couleurs métier POS (néon/or) sont toujours résolues dans les styles chargés.
      const posIntact = await page.evaluate(() => {
        const sheets = Array.from(document.styleSheets);
        let found = { neon: false, gold: false };
        for (const s of sheets) {
          let rules; try { rules = s.cssRules; } catch { continue; }
          for (const r of rules || []) {
            const t = r.cssText || '';
            if (/\.maquette-pos|\.neon-btn/.test(t)) {
              if (/49,\s*255,\s*176|31ffb0/i.test(t)) found.neon = true;
              if (/212,\s*179,\s*106|f2d58a|d4b36a/i.test(t)) found.gold = true;
            }
          }
        }
        return found;
      });
      record('Point de Vente (capture)', blocked.length === 0, `bloqués=${blocked.length}`);
      record('Point de Vente (styles métier néon/or intacts)', posIntact.neon && posIntact.gold, JSON.stringify(posIntact));
      await ctx.close();
    }

    // --- 7. Thème dynamique par établissement (mécanisme préservé)
    {
      const customTheme = {
        theme_name: 'qa-custom', mode: 'sombre',
        background_color: '#201414', background_image_url: null, background_texture: 'none',
        background_texture_color: '#c6aa78', background_texture_opacity: 0.08,
        background_image_position: 'center', background_image_size: 'cover', background_image_opacity: 1,
        logo_url: null, logo_size: 100, logo_position: 'left',
        sidebar_image_url: null, sidebar_image_opacity: 0.25, sidebar_image_position: 'center',
        card_background_image_url: null, card_background_opacity: 0.15,
        sidebar_bg_color: '#3a1f1f', sidebar_text_color: '#e8d5d5', sidebar_icon_color: '#d5a0a0', sidebar_selected_color: '#e0b0b0',
        header_bg_color: '#2a1616', header_text_color: '#f0e0e0',
        card_bg_color: '#332020', card_border_color: '#4d3333',
        button_primary_color: '#b06060', button_secondary_color: '#3d2a2a',
        text_color: '#f0e0e0', title_color: '#e8b0b0', border_color: '#4d3333', separator_color: '#3d2a2a',
        shadow_color: 'rgba(0,0,0,0.3)', notification_color: '#d5a0a0', status_color: '#d6a34d', accent_color: '#e0b0b0',
      };
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const { blocked } = await installMocks(page, { role: 'manager', theme: customTheme });
      await page.goto(`${BASE}/tableau-de-bord/`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(1800);
      const applied = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-sidebar-bg').trim());
      await shoot(page, '09-theme-dynamique-etablissement.png');
      record('thème dynamique établissement (mécanisme préservé)', applied.toLowerCase() === '#3a1f1f', `--theme-sidebar-bg=${applied}`);
      record('thème dynamique (zéro appel externe)', blocked.length === 0, `bloqués=${blocked.length}`);
      await ctx.close();
    }

    await browser.close();

    // --- Résumé
    const pass = results.filter((r) => r.ok).length;
    const failCount = results.length - pass;
    log('========================');
    log(`RÉSULTAT: ${pass} PASS / ${failCount} FAIL / ${results.length} total`);
    for (const r of results.filter((x) => !x.ok)) log('  ÉCHEC:', r.name, r.detail);
    log('Preuves:', path.relative(ROOT, OUT));
    process.exit(failCount === 0 ? 0 : 1);
  } catch (e) {
    console.error('[signature-qa] ERREUR:', e.message);
    console.error(nextLog.slice(-2000));
    process.exit(1);
  }
}

main();

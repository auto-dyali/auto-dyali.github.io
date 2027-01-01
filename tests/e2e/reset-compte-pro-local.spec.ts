import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * LOCAL ONLY (mocké) — AUCUNE connexion Staging/Production.
 * - Rend les VRAIS composants React (AbonneActionsMenu + ResetCompteModal) via harnais fixture.
 * - Le harnais src/app/e2e-reset-local est créé TEMPORAIREMENT par scripts/reset-compte-pro/run-local-e2e.mjs
 *   puis supprimé. Il ne doit jamais exister dans les sources de livraison.
 * - Réseau: seules les destinations localhost/127.0.0.1/::1 sont autorisées.
 */

const ETAB = { id: '11111111-1111-4111-8111-111111111111', name: 'ZZ_LOCAL_TEST_A', slug: 'zz-local-test-a' };
const NEIGHBOR = { id: '22222222-2222-4222-8222-222222222222', name: 'ZZ_LOCAL_TEST_B' };

type Mode = 'ventes' | 'stocks' | 'documents' | 'cheques' | 'complet';
const MODES: Array<{ mode: Mode; label: string }> = [
  { mode: 'ventes', label: 'Uniquement les ventes' },
  { mode: 'stocks', label: 'Uniquement les stocks' },
  { mode: 'documents', label: 'Uniquement les documents commerciaux' },
  { mode: 'cheques', label: 'Uniquement les chèques et historiques' },
  { mode: 'complet', label: 'Compte opérationnel complet' },
];

const PREVIEW_BASE = {
  ok: true,
  etablissement: { id: ETAB.id, name: ETAB.name, slug: ETAB.slug },
  compteurs: { ventes: 12, lignes_ventes: 34, documents: 5, cheques: 2, mouvements_stock: 7, fichiers: 3, factures_lien_ventes: 1, interventions_lien_ventes: 0 },
  lignes: { sales: 12, sale_items: 34, payments: 10 },
  tables_absentes: {},
  montants: { total_ventes: 1234.5, total_paiements: 1000 },
  bloque: false,
  bloqueurs: [],
  conserves: ['Comptes utilisateurs, rôles et permissions', 'Catalogue produits (stock remis à zéro si demandé)', 'Abonnement / plan', 'Clients et fournisseurs'],
  avertissements: ['Les factures liées aux ventes seront archivées légalement avant retrait.'],
};

function report(mode: Mode) {
  return {
    ok: true,
    mode,
    etablissement: { id: ETAB.id, name: ETAB.name },
    avant: { sales: 12, sale_items: 34, payments: 10, products: 5 },
    suppressions: { sales: 12, sale_items: 34, payments: 10 },
    apres: { sales: 0, sale_items: 0, payments: 0, products: 5 },
    documents_archivees: ['ventes', 'documents', 'complet'].includes(mode) ? 1 : 0,
    fichiers_registre_retires: mode === 'complet' ? 3 : 0,
    stock_remis_a_zero: mode === 'stocks' || mode === 'complet',
    conserves_avant: { products: 5, clients: 2, profiles: 2 },
    conserves_apres: { products: 5, clients: 2, profiles: 2 },
    executed_at: new Date().toISOString(),
  };
}

type SetupOpts = {
  role?: 'saas_admin' | 'manager' | 'inactive';
  resetDelayMs?: number;
  resetError?: string;
  previewError?: string;
  failIsSaasAdminRpc?: boolean;
};

type RpcCall = { name: string; body: Record<string, unknown> | null };

function isAllowedLocal(urlStr: string) {
  if (urlStr.startsWith('data:') || urlStr.startsWith('blob:')) return true;
  let u: URL;
  try { u = new URL(urlStr); } catch { return false; }
  const host = u.hostname;
  const okHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const okProto = u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ws:' || u.protocol === 'wss:';
  return okHost && okProto;
}

async function installNetworkGuard(target: Page | BrowserContext) {
  const blocked: string[] = [];
  await target.route('**/*', async (route) => {
    const url = route.request().url();
    if (isAllowedLocal(url)) return route.fallback();
    blocked.push(`${route.request().method()} ${url}`);
    await route.abort('blockedbyclient');
  });
  return { blocked };
}

function makeSession(role: SetupOpts['role']) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: 'fake-access-token-local-only',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'fake-refresh-token-local-only',
    user: {
      id: role === 'inactive' ? 'inactive-user-id' : (role === 'manager' ? 'manager-user-id' : 'sa-user-id'),
      aud: 'authenticated',
      role: 'authenticated',
      email: role === 'manager' ? 'manager@local.test' : 'sa@local.test',
      phone: '',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  };
}

async function setup(page: Page, opts: SetupOpts = {}) {
  const role = opts.role ?? 'saas_admin';
  const calls: RpcCall[] = [];
  let resetCalls = 0;
  const guard = await installNetworkGuard(page.context());
  // sécurité supplémentaire au niveau page (même règle)
  const pageGuard = await installNetworkGuard(page);

  await page.route('**/auth/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    const session = makeSession(role);
    const url = req.url();
    if (url.includes('/user')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session.user) });
    }
    // token / session / logout / etc.
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session) });
  });

  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' } });
    }
    const url = req.url();
    let body: Record<string, unknown> | null = null;
    try { body = req.postDataJSON() as Record<string, unknown>; } catch { body = null; }

    if (url.includes('/rpc/admin_reset_establishment_preview')) {
      calls.push({ name: 'preview', body });
      if (opts.previewError) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: opts.previewError, code: 'P0001' }) });
      const mode = (body?.p_mode || 'ventes') as Mode;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...PREVIEW_BASE, mode }) });
    }
    if (url.includes('/rpc/admin_reset_establishment')) {
      resetCalls += 1;
      calls.push({ name: 'reset', body });
      if (opts.resetDelayMs) await new Promise((r) => setTimeout(r, opts.resetDelayMs));
      if (opts.resetError) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: opts.resetError, code: 'P0001' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(report((body?.p_mode || 'ventes') as Mode)) });
    }
    if (url.includes('/rpc/is_saas_admin')) {
      if (opts.failIsSaasAdminRpc) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'rpc failed' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(role === 'saas_admin') });
    }
    if (url.includes('/rest/v1/profiles')) {
      const profile = role === 'saas_admin'
        ? { id: 'sa-user-id', role: 'saas_admin', full_name: 'SA Local', is_active: true }
        : role === 'manager'
          ? { id: 'manager-user-id', role: 'manager', full_name: 'Manager Local', is_active: true }
          : { id: 'inactive-user-id', role: 'saas_admin', full_name: 'Inactive SA', is_active: false };
      // supabase-js may ask for object or array depending on .single()/.maybeSingle()
      const wantsArray = !req.headers()['accept']?.includes('application/vnd.pgrst.object+json');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(wantsArray ? [profile] : profile) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });

  await page.addInitScript((session) => {
    // Contrat Supabase v2: stockage localStorage key sb-<ref>-auth-token
    // (le ref dérivé de http://127.0.0.1:54321 est "127" => sb-127-auth-token)
    const keys = [
      'sb-127-auth-token',
      'sb-127.0.0.1-auth-token',
      'sb-localhost-auth-token',
      'sb-local-auth-token',
      'sb-127.0.0.1:54321-auth-token',
    ];
    for (const key of keys) localStorage.setItem(key, JSON.stringify(session));

    // Évite un deadlock navigator.locks dans le client Supabase v2 en test isolé.
    // (Pas de contournement sécurité: seulement sérialisation lock -> exécution immédiate.)
    type LockCb = (lock: { name: string; mode: string }) => Promise<unknown> | unknown;
    const fakeLocks = {
      request: async (_name: string, _opts: LockCb | { mode?: string }, cb?: LockCb) => {
        const callback = typeof _opts === 'function' ? _opts : cb;
        const options = typeof _opts === 'function' ? {} : _opts;
        if (!callback) return undefined;
        return await callback({ name: _name, mode: options?.mode ?? 'exclusive' });
      },
      query: async () => ({ held: [], pending: [] }),
    };
    try { Object.defineProperty(navigator, 'locks', { value: fakeLocks, configurable: true, writable: true }); } catch {
      try { Object.defineProperty(Object.getPrototypeOf(navigator), 'locks', { get: () => fakeLocks, configurable: true }); } catch { /* ignore */ }
    }
  }, makeSession(role));

  return {
    calls,
    getResetCalls: () => resetCalls,
    getBlocked: () => [...guard.blocked, ...pageGuard.blocked],
  };
}

async function openModalAsSA(page: Page) {
  await page.goto('/e2e-reset-local/');
  await expect(page.getByRole('heading', { name: 'Entreprises (test local)' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(ETAB.name).first()).toBeVisible();
  await expect(page.getByText(NEIGHBOR.name).first()).toBeVisible();
  const trigger = page.getByRole('button', { name: new RegExp(`Actions pour ${ETAB.name}`, 'i') }).first();
  await trigger.click();
  const menu = page.getByRole('menu', { name: new RegExp(`Actions pour ${ETAB.name}`, 'i') });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: new RegExp(`Réinitialiser le compte de ${ETAB.name}`, 'i') }).click();
  const dialog = page.getByRole('dialog', { name: new RegExp(`Réinitialiser le compte de ${ETAB.name}`, 'i') });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Aperçu serveur/i).first()).toBeVisible({ timeout: 10000 });
  return dialog;
}

async function fillConfirm(dialog: ReturnType<Page['getByRole']>, modeLabel?: string) {
  if (modeLabel) {
    await dialog.getByRole('radio', { name: new RegExp(modeLabel, 'i') }).click();
    await expect(dialog.getByText(/Aperçu serveur/i).first()).toBeVisible({ timeout: 10000 });
  }
  await dialog.getByRole('textbox', { name: /Nom exact de l'établissement à réinitialiser/i }).fill(ETAB.name);
  await dialog.getByRole('checkbox').check();
}

test.describe('Reset compte pro — LOCAL CHROMIUM MOCK (pas Staging/Prod)', () => {
  test('A. Super Admin autorisé: action visible + ouverture/fermeture + bon établissement + annulation sans appel destructif', async ({ page }) => {
    const mock = await setup(page, { role: 'saas_admin' });
    const dialog = await openModalAsSA(page);
    await expect(dialog.getByText(ETAB.name).first()).toBeVisible();
    await expect(dialog.getByText(ETAB.id).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/local-reset-ouverture.png', fullPage: true });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(mock.getResetCalls()).toBe(0);
    expect(mock.getBlocked()).toEqual([]);
  });

  test('B. Utilisateur non autorisé: accès refusé, aucune requête destructive, aucun contournement', async ({ page }) => {
    const mock = await setup(page, { role: 'manager' });
    await page.goto('/e2e-reset-local/');
    await expect(page.getByRole('alert').filter({ hasText: /Accès refusé/i })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Accès refusé : cette page est réservée à l’administrateur de la plateforme.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Actions pour/i })).toHaveCount(0);
    await expect(page.getByText(/Réinitialiser le compte/)).toHaveCount(0);
    expect(mock.getResetCalls()).toBe(0);
    expect(mock.calls.filter((c) => c.name === 'reset')).toHaveLength(0);
    expect(mock.getBlocked()).toEqual([]);
  });

  test('aperçu compteurs + 5 modes visibles', async ({ page }) => {
    const mock = await setup(page);
    const dialog = await openModalAsSA(page);
    await expect(dialog.getByText('12').first()).toBeVisible(); // compteur ventes
    for (const m of MODES) {
      await expect(dialog.getByText(m.label, { exact: false }).first()).toBeVisible();
    }
    // navigation clavier basique: Tab atteint le champ nom puis checkbox
    await dialog.getByRole('radio', { name: /Uniquement les ventes/i }).focus();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('textbox', { name: /Nom exact de l'établissement à réinitialiser/i })).toBeFocused();
    await page.screenshot({ path: 'test-results/local-reset-apercu-5-modes.png', fullPage: true });
    expect(mock.getBlocked()).toEqual([]);
  });

  test('nom incorrect + confirmation incomplète => exécution impossible', async ({ page }) => {
    const mock = await setup(page);
    const dialog = await openModalAsSA(page);
    const confirmBtn = dialog.getByRole('button', { name: /Confirmer la réinitialisation/i });
    await dialog.getByRole('textbox', { name: /Nom exact de l'établissement à réinitialiser/i }).fill('MAUVAIS');
    await expect(confirmBtn).toBeDisabled();
    await dialog.getByRole('textbox', { name: /Nom exact de l'établissement à réinitialiser/i }).fill(ETAB.name);
    await expect(confirmBtn).toBeDisabled(); // case non cochée
    await dialog.getByRole('checkbox').check();
    await expect(confirmBtn).toBeEnabled();
    await page.screenshot({ path: 'test-results/local-reset-confirmation.png', fullPage: true });
    expect(mock.getResetCalls()).toBe(0);
    expect(mock.getBlocked()).toEqual([]);
  });

  test('double clic => une seule requête destructive + bouton désactivé pendant exécution', async ({ page }) => {
    const mock = await setup(page, { resetDelayMs: 2500 });
    const dialog = await openModalAsSA(page);
    await fillConfirm(dialog, 'Uniquement les ventes');
    const btn = dialog.getByRole('button', { name: /Confirmer la réinitialisation/i });
    await btn.click();
    // le bouton garde son aria-label mais passe en état "en cours" + disabled
    const inProgress = dialog.getByRole('button', { name: /Confirmer la réinitialisation/i });
    await expect(inProgress).toBeDisabled({ timeout: 2000 });
    await expect(inProgress).toContainText(/Réinitialisation en cours/i);
    // tentative de second clic pendant l'exécution (doit être ignoré car bouton désactivé)
    await inProgress.click({ force: true }).catch(() => {});
    await expect(dialog.getByText(/Rapport de réinitialisation/i)).toBeVisible({ timeout: 15000 });
    expect(mock.getResetCalls()).toBe(1);
    expect(mock.getBlocked()).toEqual([]);
  });

  test('erreur serveur => message explicite, pas de faux succès', async ({ page }) => {
    const mock = await setup(page, { resetError: 'ACCES_REFUSE' });
    const dialog = await openModalAsSA(page);
    await fillConfirm(dialog, 'Uniquement les ventes');
    await dialog.getByRole('button', { name: /Confirmer la réinitialisation/i }).click();
    await expect(dialog.getByText(/ACCES_REFUSE/i)).toBeVisible({ timeout: 10000 });
    await expect(dialog.getByText(/Rapport de réinitialisation/i)).not.toBeVisible();
    await page.screenshot({ path: 'test-results/local-reset-erreur.png', fullPage: true });
    expect(mock.getResetCalls()).toBe(1);
    expect(mock.getBlocked()).toEqual([]);
  });

  for (const m of MODES) {
    test(`mode ${m.mode}: payload correct + seul id cible + voisin non touché`, async ({ page }) => {
      const mock = await setup(page);
      const dialog = await openModalAsSA(page);
      await fillConfirm(dialog, m.label);
      await dialog.getByRole('button', { name: /Confirmer la réinitialisation/i }).click();
      await expect(dialog.getByText(/Rapport de réinitialisation/i)).toBeVisible({ timeout: 15000 });
      if (m.mode === 'stocks') await page.screenshot({ path: 'test-results/local-reset-succes.png', fullPage: true });

      const resetCalls = mock.calls.filter((c) => c.name === 'reset');
      expect(resetCalls).toHaveLength(1);
      const body = resetCalls[0].body;
      if (!body) throw new Error('NO-GO: body de la requête reset absent');
      expect(body.p_establishment_id).toBe(ETAB.id);
      expect(body.p_mode).toBe(m.mode);
      expect(body.p_confirm_name).toBe(ETAB.name);
      expect(body.p_final_confirm).toBe(true);
      const raw = JSON.stringify(body);
      expect(raw).not.toContain(NEIGHBOR.id);
      expect(raw).not.toContain(NEIGHBOR.name);

      // l'aperçu a été demandé pour ce mode
      const previews = mock.calls.filter((c) => c.name === 'preview');
      expect(previews.some((p) => p.body?.p_mode === m.mode)).toBe(true);
      expect(previews.every((p) => p.body?.p_establishment_id === ETAB.id)).toBe(true);

      await dialog.getByRole('button', { name: /Fermer/i }).click();
      await expect(page.getByText(NEIGHBOR.name).first()).toBeVisible();
      expect(mock.getBlocked()).toEqual([]);
    });
  }

  for (const vp of [
    { name: '390x844', width: 390, height: 844 },
    { name: '768x1024', width: 768, height: 1024 },
    { name: '1280x800', width: 1280, height: 800 },
  ]) {
    test(`responsive ${vp.name}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();
      const mock = await setup(page);
      const dialog = await openModalAsSA(page);
      await expect(dialog.getByRole('heading', { name: /Réinitialiser le compte/i })).toBeVisible();
      await expect(dialog.getByRole('button', { name: /Confirmer la réinitialisation/i })).toBeVisible();
      await expect(dialog.getByRole('button', { name: /Annuler|Fermer/i }).first()).toBeVisible();
      // pas de débordement horizontal majeur
      const overflow = await page.evaluate(() => {
        const el = document.scrollingElement || document.documentElement;
        return Math.max(0, el.scrollWidth - window.innerWidth);
      });
      expect(overflow).toBeLessThanOrEqual(40);
      // modal visible dans le viewport
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(-1);
        expect(box.y).toBeGreaterThanOrEqual(-1);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 40);
      }
      // navigation clavier: Escape ferme le modal
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      expect(mock.getResetCalls()).toBe(0);
      await page.screenshot({ path: `test-results/local-reset-${vp.name}.png`, fullPage: true });
      expect(mock.getBlocked()).toEqual([]);
      await context.close();
    });
  }
});

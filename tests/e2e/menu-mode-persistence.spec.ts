import { test, expect, type Page } from '@playwright/test';
import { installSupabaseMocks } from './mock-supabase';

/**
 * AUTO DYALI — Persistance du mode menu « Toujours développé /
 * Réduire après sélection » (clé auto-dyali-sidebar-auto-reduce).
 *
 * 100 % LOCAL et MOCKÉ : aucune requête réelle Supabase, aucune écriture
 * distante. Vérifie la préférence (défaut : Toujours développé), sa
 * persistance localeStorage et l'opt-in de la réduction automatique
 * après sélection sur desktop.
 */

const FEATURES_COMPLETES = [
  'dashboard', 'clients', 'vehicles', 'catalogue', 'stock', 'pos', 'invoices',
  'quotes', 'suppliers', 'reports_basic', 'stock_advanced', 'purchasing',
  'employees', 'workshop', 'appointments', 'tires', 'barcode', 'excel',
  'reports_finance', 'cheques', 'alerts', 'crm', 'ai', 'automation',
  'analytics', 'multisite', 'whatsapp', 'custom_reports',
  'advanced_permissions', 'advanced_suppliers', 'support',
];

async function connecterManager(page: Page) {
  await installSupabaseMocks(page, { role: 'manager', loginOk: true, profileRole: 'manager' });
  await page.route('**/rest/v1/rpc/my_features**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(FEATURES_COMPLETES.map((feature_key) => ({ feature_key, enabled: true }))),
    }));
  await page.route('**/rest/v1/rpc/my_plan**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify('gold') }));
  await page.goto('/connexion/');
  await page.getByPlaceholder(/email/i).fill('user@test.local');
  await page.getByPlaceholder(/mot de passe/i).fill('password123');
  await page.getByRole('button', { name: /se connecter|connexion/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 20_000 });
}

test.describe('Mode menu persistant (PRO)', () => {
  test('mode « Réduire après sélection » : persiste (localStorage) et réduit au clic nav', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecterManager(page);
    await page.goto('/tableau-de-bord');
    await page.waitForTimeout(600);

    // Le mode réduit après sélection n'est pas activé par défaut.
    const btnToujours = page.getByRole('button', { name: 'Mode du menu : Toujours développé' });
    await expect(btnToujours).toBeVisible();
    const modeDefaut = await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar-auto-reduce'));
    expect(modeDefaut).toBe(null);

    const btnApres = page.getByRole('button', { name: 'Mode du menu : Réduire après sélection' });
    await expect(btnApres).toBeVisible();
    await btnApres.click();
    const modeActive = await page.evaluate(() => localStorage.getItem('auto-dyali-menu-mode'));
    expect(modeActive).toBe('apres-selection');
    const modeLegacy = await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar-auto-reduce'));
    expect(modeLegacy).toBe('1');

    // Clic sur une entrée de navigation : la barre latérale se réduit.
    const lienStock = page.locator('aside').first()
      .getByRole('link', { name: 'Stock', exact: true });
    await expect(lienStock).toBeVisible();
    await lienStock.click();
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/tableau-de-bord\/stock/);
    await expect(page.locator('aside').first()).toHaveClass(/is-collapsed/);
    const etatSidebar = await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar'));
    expect(etatSidebar).toBe('collapsed');
  });

  test('mode « Toujours développé » (défaut) : persiste et ne réduit pas après clic', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecterManager(page);
    await page.goto('/tableau-de-bord');
    await page.waitForTimeout(600);

    // Défaut : mode « Toujours développé » (auto-reduction désactivée).
    const modeParDefaut = await page.evaluate(() => localStorage.getItem('auto-dyali-menu-mode'));
    expect(modeParDefaut).toBe(null);
    const btnToujours = page.getByRole('button', { name: 'Mode du menu : Toujours développé' });
    await expect(btnToujours).toBeVisible();
    await expect(btnToujours).toHaveAttribute('aria-pressed', 'true');

    // Clic sur une entrée de navigation : le menu ne se réduit pas.
    const lienStock = page.locator('aside').first()
      .getByRole('link', { name: 'Stock', exact: true });
    await expect(lienStock).toBeVisible();
    await lienStock.click();
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/tableau-de-bord\/stock/);
    await expect(page.locator('aside').first()).not.toHaveClass(/is-collapsed/);
  });

  test('persistance mode après rechargement', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecterManager(page);
    await page.addInitScript(() => localStorage.setItem('auto-dyali-menu-mode', 'apres-selection'));
    await page.goto('/tableau-de-bord');
    await page.waitForTimeout(600);

    // La préférence persistée est bien lue : « Réduire après sélection ».
    const btnApres = page.getByRole('button', { name: 'Mode du menu : Réduire après sélection' });
    await expect(btnApres).toBeVisible();
    await expect(btnApres).toHaveAttribute('aria-pressed', 'true');
  });
});

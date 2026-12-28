/**
 * Générateur des captures avant/après de vérification globale.
 * Auth simulée (Supabase mocké), aucune donnée réelle.
 *   CAPTURE_PREFIX=avant PLAYWRIGHT_BASE_URL=http://127.0.0.1:3105 npx playwright test tests/e2e/captures-verification-globale.spec.ts
 *   CAPTURE_PREFIX=apres PLAYWRIGHT_BASE_URL=http://127.0.0.1:3101 npx playwright test tests/e2e/captures-verification-globale.spec.ts
 */
import { test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mockLogin } from './fixtures/responsive-fixtures';

const PREFIX = process.env.CAPTURE_PREFIX || 'apres';
const BASE = 'tests/e2e/captures/verification-globale';

async function shot(page: Page, role: string, name: string) {
  const dir = `${BASE}/${role}`;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${PREFIX}-${name}.png` });
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(60_000);

test('captures manager', async ({ page }) => {
  await mockLogin(page, 'manager');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/tableau-de-bord/clients/');
  await page.waitForTimeout(1500);
  await shot(page, 'manager', 'clients-320');
  const rechercheClients = page.locator('input[type="search"]:visible').first();
  if (await rechercheClients.count()) {
    await rechercheClients.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(200);
    await shot(page, 'manager', 'clients-recherche-320');
  }

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/tableau-de-bord/stock/');
  await page.waitForFunction(() => document.body.innerText.includes('Filtre à huile MANN'));
  await page.getByRole('button', { name: /Nouveau produit/i }).click();
  await page.waitForTimeout(600);
  await shot(page, 'manager', 'stock-modale-360');

  await page.goto('/tableau-de-bord/point-de-vente/');
  await page.waitForTimeout(1500);
  await shot(page, 'manager', 'pos-360');

  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/tableau-de-bord/comptes/');
  await page.waitForTimeout(1500);
  await shot(page, 'manager', 'comptes-320');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tableau-de-bord/rapports/');
  await page.waitForTimeout(1500);
  await shot(page, 'manager', 'rapports-1440');

  await page.goto('/tableau-de-bord/vehicules/');
  await page.waitForFunction(() => document.body.innerText.includes('12345-A-1'));
  await page.getByRole('button', { name: /Nouveau véhicule/i }).click();
  await page.waitForTimeout(400);
  const combo = page.getByRole('dialog').locator('button.select-premium-compact').first();
  if (await combo.count()) {
    await combo.click();
    await page.waitForTimeout(400);
  }
  await shot(page, 'manager', 'vehicules-modale-1440');
});

test('captures employe', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mockLogin(page, 'employee');
  await page.goto('/employe/interventions/nouvelle/');
  await page.waitForTimeout(1800);
  await shot(page, 'employe', 'nouvelle-intervention-360');
});

test('captures super-admin', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockLogin(page, 'saas_admin');
  await page.goto('/super-admin/');
  await page.waitForTimeout(1800);
  await shot(page, 'super-admin', 'dashboard-320');
  const audit = page.getByText('admin_renew_subscription').first();
  if (await audit.count()) {
    await audit.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(200);
    await shot(page, 'super-admin', 'dashboard-audit-320');
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/super-admin/managers/');
  await page.waitForFunction(() => document.body.innerText.includes('Manager Test'));
  await page.getByRole('button', { name: /Actions pour Manager Test/i }).first().click();
  await page.waitForTimeout(400);
  await shot(page, 'super-admin', 'managers-options-390');
});

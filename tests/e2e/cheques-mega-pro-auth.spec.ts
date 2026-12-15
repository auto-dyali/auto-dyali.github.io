import { test, expect } from '@playwright/test';
import { loginAs, gotoCheques, expectNoHorizontalOverflow } from './fixtures/cheques-auth';

function hasCreds(role: 'manager' | 'caissier') {
  const email = process.env[role === 'manager' ? 'E2E_MANAGER_EMAIL' : 'E2E_CAISSIER_EMAIL'];
  const password = process.env[role === 'manager' ? 'E2E_MANAGER_PASSWORD' : 'E2E_CAISSIER_PASSWORD'];
  return Boolean(process.env.E2E_BASE_URL && email && password);
}

/**
 * E2E authentifié Chèques MEGA PRO (staging).
 * Prérequis local (non versionné): .env.playwright.local
 *   E2E_BASE_URL, E2E_MANAGER_EMAIL/PASSWORD, E2E_CAISSIER_EMAIL/PASSWORD
 * Lancer:
 *   set -a && source .env.playwright.local && set +a && PLAYWRIGHT_BASE_URL=$E2E_BASE_URL npx playwright test tests/e2e/cheques-mega-pro-auth.spec.ts
 * Ne jamais commiter de secrets.
 */

const viewports = [
  { name: 'pc', width: 1440, height: 900 },
  { name: 'tablette', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

test.describe('Chèques MEGA PRO - manager (authentifié)', () => {
  test.skip(!hasCreds('manager'), 'Identifiants manager manquants (.env.playwright.local).');
  for (const vp of viewports) {
    test(`manager ${vp.name} ${vp.width}x${vp.height}`, async ({ page }) => {
      await loginAs(page, 'manager');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoCheques(page);
      await expect(page.getByText(/Encaiss/i).first()).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Ouvre la première fiche si présente
      const firstRow = page.locator('table tbody tr').first();
      if (await firstRow.count()) {
        await firstRow.click();
        const drawer = page.locator('[role="dialog"]').first();
        await drawer.waitFor({ timeout: 10000 });
        await expect(drawer.getByText(/Échéance initiale/i).first()).toBeVisible();
        await expect(drawer.getByText(/Échéance effective/i).first()).toBeVisible();
        await expect(drawer.getByText('Historique', { exact: true }).first()).toBeVisible();
        await expectNoHorizontalOverflow(page);
        await drawer.getByRole('button', { name: /Fermer/i }).first().click().catch(() => null);
      }

      await page.screenshot({ path: `test-results/cheques-auth-manager-${vp.name}.png`, fullPage: false });
    });
  }
});

test.describe('Chèques MEGA PRO - caissier (authentifié)', () => {
  test.skip(!hasCreds('caissier'), 'Identifiants caissier manquants (.env.playwright.local).');
  for (const vp of viewports) {
    test(`caissier ${vp.name} ${vp.width}x${vp.height}`, async ({ page }) => {
      await loginAs(page, 'caissier');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoCheques(page);
      await expect(page.getByText(/Encaiss/i).first()).toBeVisible();
      await expectNoHorizontalOverflow(page);

      const firstRow = page.locator('table tbody tr').first();
      if (await firstRow.count()) {
        await firstRow.click();
        const drawer = page.locator('[role="dialog"]').first();
        await drawer.waitFor({ timeout: 10000 });
        await expect(drawer.getByText('Historique', { exact: true }).first()).toBeVisible();
        // Actions sensibles: le caissier ne doit pas voir d'action interdite si UI restreinte (à compléter selon matrice)
        await expectNoHorizontalOverflow(page);
      }

      await page.screenshot({ path: `test-results/cheques-auth-caissier-${vp.name}.png`, fullPage: false });
    });
  }
});

import { test, expect } from '@playwright/test';
import { loginAs, expectNoHorizontalOverflow } from './fixtures/cheques-auth';

function hasCreds() {
  return Boolean(process.env.E2E_MANAGER_EMAIL && process.env.E2E_MANAGER_PASSWORD);
}

const viewports = [
  { name: 'pc', width: 1440, height: 900 },
  { name: 'tablette', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

test.describe('Achats/Fournisseurs STAGING smoke (manager)', () => {
  test.skip(!hasCreds(), 'Identifiants manager manquants.');

  for (const vp of viewports) {
    test(`fournisseurs ${vp.name}`, async ({ page }) => {
      await loginAs(page, 'manager');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/tableau-de-bord/fournisseurs/');
      await page.getByRole('heading', { name: 'Fournisseurs & Achats', exact: true }).waitFor({ timeout: 15000 });
      await expectNoHorizontalOverflow(page);

      const row = page.locator('table tbody tr').first();
      await expect(row).toBeVisible({ timeout: 15000 });
      await row.getByRole('button', { name: /Ouvrir la fiche/i }).click();
      const dialog = page.locator('[role="dialog"]').first();
      await dialog.waitFor({ timeout: 10000 });

      // Onglets présents
      for (const name of ['Informations', 'Bons de commande', 'Bons de livraison', 'Réceptions', 'Factures', 'Retours & avoirs', 'Historique']) {
        await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
      }

      // BC form
      await dialog.getByRole('button', { name: 'Bons de commande', exact: true }).click();
      await dialog.getByRole('button', { name: /Nouveau bon de commande/i }).click();
      await expect(dialog.getByPlaceholder('Réf. BC (auto si vide)')).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // BL tab
      await dialog.getByRole('button', { name: 'Bons de livraison', exact: true }).click();
      await dialog.getByRole('button', { name: /Nouveau BL/i }).click();
      await expect(dialog.getByPlaceholder('Réf. BL fournisseur')).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Historique / vue unifiée
      await dialog.getByRole('button', { name: 'Historique', exact: true }).click();
      await expect(dialog.getByText(/Vue unifiée/i)).toBeVisible();

      await page.screenshot({ path: `test-results/achats-smoke-${vp.name}.png`, fullPage: false });
    });
  }
});

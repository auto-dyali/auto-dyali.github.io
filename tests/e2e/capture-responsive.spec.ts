import { test, expect } from '@playwright/test';

/**
 * Captures visuelles réelles du Dashboard Employé — Chantier 2.
 * EXÉCUTÉ UNIQUEMENT si PLAYWRIGHT_TEST_EMAIL / PLAYWRIGHT_TEST_PASSWORD sont définis.
 * Aucun mot de passe dans le code, les logs ou les rapports.
 */

const VIEWPORTS = [
  { name: 'smartphone', width: 390, height: 844 },
  { name: 'tablette', width: 820, height: 1180 },
  { name: 'ordinateur', width: 1366, height: 900 },
];

test.describe('Captures réelles — Dashboard Employé (responsive)', () => {
  for (const vp of VIEWPORTS) {
    test(`accueil employé — ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      test.skip(
        !process.env.PLAYWRIGHT_TEST_EMAIL || !process.env.PLAYWRIGHT_TEST_PASSWORD,
        'PLAYWRIGHT_TEST_EMAIL/PLAYWRIGHT_TEST_PASSWORD requis (compte employé Staging autorisé)'
      );

      await page.goto('/connexion/');
      await page.getByLabel(/email|identifiant/i).first().fill(process.env.PLAYWRIGHT_TEST_EMAIL!);
      await page.getByLabel(/mot de passe|password/i).first().fill(process.env.PLAYWRIGHT_TEST_PASSWORD!);
      await page.getByRole('button', { name: /connexion|se connecter/i }).click();
      await expect(page).not.toHaveURL(/connexion/);

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/employe/interventions/');
      await expect(page.getByText(/Bonjour|Tickets d\'intervention/)).toBeVisible();

      await page.screenshot({
        path: `tests/e2e/captures/employe-accueil-${vp.name}.png`,
        fullPage: true,
      });
    });

    test(`création intervention — ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      test.skip(
        !process.env.PLAYWRIGHT_TEST_EMAIL || !process.env.PLAYWRIGHT_TEST_PASSWORD,
        'PLAYWRIGHT_TEST_EMAIL/PLAYWRIGHT_TEST_PASSWORD requis'
      );

      await page.goto('/connexion/');
      await page.getByLabel(/email|identifiant/i).first().fill(process.env.PLAYWRIGHT_TEST_EMAIL!);
      await page.getByLabel(/mot de passe|password/i).first().fill(process.env.PLAYWRIGHT_TEST_PASSWORD!);
      await page.getByRole('button', { name: /connexion|se connecter/i }).click();
      await expect(page).not.toHaveURL(/connexion/);

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/employe/interventions/nouvelle/');
      await expect(page.getByText(/nouvelle intervention/i)).toBeVisible();

      await page.screenshot({
        path: `tests/e2e/captures/employe-creation-${vp.name}.png`,
        fullPage: true,
      });
    });
  }
});

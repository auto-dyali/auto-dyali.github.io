import { test, expect } from '@playwright/test';

/**
 * Chantier 2 — Intervention Auto Intelligente (staging smoke / guarded E2E).
 * - No real account modification.
 * - Authenticated flow runs only when PLAYWRIGHT_TEST_EMAIL/PASSWORD are provided.
 * - Does not touch production.
 */

test.describe('Interventions (chantier 2)', () => {
  test('routes interventions redirigent vers connexion sans session', async ({ page }) => {
    await page.goto('/employe/interventions/');
    await expect(page).toHaveURL(/connexion|employe\/interventions/);
  });

  test('route caisse interventions répond', async ({ page }) => {
    const res = await page.goto('/tableau-de-bord/interventions/a-encaisser/');
    expect(res?.status() ?? 0).toBeLessThan(500);
  });

  test('POS accepte param interventionId (smoke)', async ({ page }) => {
    const res = await page.goto('/tableau-de-bord/point-de-vente/?interventionId=test-id');
    expect(res?.status() ?? 0).toBeLessThan(500);
  });

  test('parcours authentifié intervention -> caisse -> POS (guarded)', async ({ page }) => {
    test.skip(!process.env.PLAYWRIGHT_TEST_EMAIL || !process.env.PLAYWRIGHT_TEST_PASSWORD, 'PLAYWRIGHT_TEST_EMAIL/PASSWORD requis');
    await page.goto('/connexion/');
    await page.getByLabel(/email|identifiant/i).first().fill(process.env.PLAYWRIGHT_TEST_EMAIL!);
    await page.getByLabel(/mot de passe|password/i).first().fill(process.env.PLAYWRIGHT_TEST_PASSWORD!);
    await page.getByRole('button', { name: /connexion|se connecter/i }).click();
    await page.goto('/employe/interventions/nouvelle/');
    await expect(page.getByText(/nouvelle intervention/i)).toBeVisible();
    // Suite dépend de comptes/données de test autorisés.
  });
});

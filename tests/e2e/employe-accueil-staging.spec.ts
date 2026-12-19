import { test, expect, type Page } from '@playwright/test';

/**
 * Chantier 2 — Accueil Employé `/employe/` : la nouvelle expérience est bien
 * l'espace principal (KPI Interventions + filtres, création/suivi directs,
 * raccourcis Scanner / Pointage / Historique / Profil conservés), l'ancien
 * tableau de bord (work_orders, Rendez-vous, Tâches) a disparu.
 *
 * Prérequis Staging (yocufscgninxiihwiepa) : serveur exporté servi sur
 * PLAYWRIGHT_BASE_URL + compte employé E2E_TEST_* (.env.playwright.local).
 * Preuves : captures dans tests/e2e/evidence/employe-accueil/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/employe-accueil';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

test.describe('Accueil Employé — nouvelle expérience (Staging)', () => {
  test('sans session : redirection /connexion/ sans aucune donnée', async ({ page }) => {
    await page.goto('/employe/');
    await page.waitForURL((u) => u.pathname.startsWith('/connexion'), { timeout: 30_000 });
    const body = await page.locator('body').innerText();
    expect(body).not.toMatch(/Bonjour/);
    expect(body).not.toMatch(/Ordre de réparation/);
    expect(body).not.toMatch(/Rendez-vous/);
  });

  test.skip(!EMP_EMAIL || !EMP_PASS,
    'Compte E2E requis : E2E_TEST_EMAIL/PASSWORD (.env.playwright.local)');

  test('employé authentifié : nouvelle expérience, KPI, raccourcis, responsive 8/4/2', async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/');

    await expect(page.getByRole('heading', { name: /Bonjour/i }).first(), 'salutation').toBeVisible({ timeout: 30_000 });

    // Navigation harmonisée (mêmes entrées que la page Interventions).
    const nav = page.locator('nav[aria-label="Navigation Employé"]');
    for (const name of [/^Accueil$/, /^Interventions$/, /Nouvelle intervention/i, /^Historique$/, /^Scanner$/, /^Pointage$/, /^Profil$/]) {
      await expect(nav.getByRole('link', { name }).first(), `nav ${name}`).toBeVisible({ timeout: 15_000 });
    }
    await expect(nav.getByRole('button', { name: /Déconnexion/i }), 'nav Déconnexion').toBeVisible();

    // L'ancienne interface a disparu de l'accueil.
    const body = await page.locator('body').innerText();
    expect(body, 'ancienne liste work_orders absente').not.toMatch(/Ordre de réparation/);
    expect(body, 'ancienne section Rendez-vous absente').not.toMatch(/Rendez-vous/);
    expect(body, 'ancienne section Tâches absente').not.toMatch(/Tâches/);

    // KPI Interventions réels + filtres (dashboard partagé).
    await expect(page.locator('.ivd-kpi-card').first(), 'KPI interventions').toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.ivd-root').first(), 'racine dashboard').toBeVisible();

    // Accès direct création + suivi + profil.
    await expect(page.locator('header').getByRole('link', { name: /Nouvelle intervention/i }), 'CTA création').toBeVisible();
    await expect(page.getByRole('heading', { name: 'Profil', exact: true }), 'bloc Profil').toBeVisible();
    await expect(page.getByRole('link', { name: /Changer le mot de passe/i }), 'sécurité compte').toBeVisible();

    // Zones tactiles : aucune cible nav sous 44 px.
    const tropPetites = await page.locator('.iv-navlink').evaluateAll(
      (els) => els.filter((el) => el.getBoundingClientRect().height < 44).length,
    );
    expect(tropPetites, 'zones tactiles >= 44px').toBe(0);

    // Preuves responsive : desktop, tablette (2 orientations), smartphone (2 orientations).
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: `${EVIDENCE}/01-accueil-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.screenshot({ path: `${EVIDENCE}/02-accueil-tablette-portrait.png`, fullPage: true });
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.screenshot({ path: `${EVIDENCE}/03-accueil-tablette-paysage.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/04-accueil-smartphone-portrait.png`, fullPage: true });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.screenshot({ path: `${EVIDENCE}/05-accueil-smartphone-paysage.png`, fullPage: true });
  });
});

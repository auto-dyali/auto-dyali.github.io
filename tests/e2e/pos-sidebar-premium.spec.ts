import { test, expect, type Page } from '@playwright/test';
import { mockLogin } from './fixtures/responsive-fixtures';

/**
 * Point de vente — commandes regroupées dans la barre latérale (desktop).
 *
 * AUTHENTIFICATION SIMULÉE + DONNÉES FICTIVES : toutes les requêtes Supabase
 * sont interceptées localement par la fixture (aucun appel réel, aucune
 * mutation). Ces tests valident la présentation responsive et les
 * interactions d'interface, sans modifier les calculs ni le flux de vente.
 */

const POS_PATH = '/tableau-de-bord/point-de-vente/';

async function ouvrirPos(page: Page) {
  await mockLogin(page, 'manager');
  await page.goto(POS_PATH);
  await page.waitForFunction(
    () => document.body.innerText.includes('AUTO POS'),
    undefined,
    { timeout: 20_000 },
  );
  await expect(page.getByRole('button', { name: 'Mode KPI' })).toBeVisible();
}

function outilsSidebar(page: Page) {
  return page.locator('#pos-sidebar-tools .pos-sidebar-tools');
}

test.describe('Point de vente — barre latérale desktop (≥ 1024 px)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('regroupe marque, établissement, notifications, compte, filtres, recherche et modes', async ({ page }) => {
    await ouvrirPos(page);

    const aside = page.locator('aside.app-sidebar').first();
    await expect(aside).toBeVisible();
    const asideBox = await aside.boundingBox();
    expect(asideBox?.width).toBeGreaterThanOrEqual(288);

    const tools = outilsSidebar(page);
    await expect(tools).toBeVisible();
    await expect(tools.getByText('AUTO DYALI', { exact: true })).toBeVisible();
    await expect(tools.getByText('AUTO POS', { exact: true })).toBeVisible();
    await expect(tools.getByText('Votre partenaire automobile de confiance')).toBeVisible();
    await expect(tools.getByText('Atelier Centre', { exact: true })).toBeVisible();
    await expect(tools.getByRole('link', { name: 'Notifications' })).toBeVisible();
    await expect(tools.getByRole('button', { name: /^Menu du compte de/ })).toBeVisible();

    // Combos et recherche élargis dans la sidebar.
    const combos = tools.locator('.pos-filter-combo > .champ');
    await expect(combos).toHaveCount(3);
    for (const combo of await combos.all()) {
      const box = await combo.boundingBox();
      expect(box?.width).toBeGreaterThan(220);
    }
    const search = tools.locator('label.maquette-search');
    await expect(search).toBeVisible();
    const searchBox = await search.boundingBox();
    expect(searchBox?.width).toBeGreaterThan(220);
    await expect(tools.getByRole('button', { name: 'Mode KPI' })).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Mode Liste' })).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Actualiser le catalogue' })).toBeVisible();

    // Un seul champ de recherche, dans le portail sidebar.
    await expect(page.getByLabel('Rechercher un produit')).toHaveCount(1);
    await expect(page.locator('section[aria-label="Point de Vente"] > header')).toHaveCount(0);

    // Le menu de navigation reste sous les outils.
    const navLink = aside.getByRole('link', { name: /Tableau de bord/ }).first();
    await expect(navLink).toBeVisible();
    const toolsBox = await tools.boundingBox();
    const navBox = await navLink.boundingBox();
    expect(navBox!.y).toBeGreaterThan(toolsBox!.y + toolsBox!.height - 1);

    // Aucun débordement horizontal de la page.
    const dims = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(dims.scroll).toBeLessThanOrEqual(dims.client);
  });

  test('combobox, recherche, modes et menu compte sont utilisables depuis la sidebar', async ({ page }) => {
    await ouvrirPos(page);
    const tools = outilsSidebar(page);

    // Combobox Type : panneau contenu dans la largeur de la sidebar.
    const asideBox = await page.locator('aside.app-sidebar').first().boundingBox();
    await tools.getByRole('button', { name: 'Étape 1 — Type' }).click();
    const panneau = tools.locator('.combo-panneau');
    await expect(panneau).toBeVisible();
    const panneauBox = await panneau.boundingBox();
    expect(panneauBox!.width).toBeLessThanOrEqual(asideBox!.width);
    expect(panneauBox!.x).toBeGreaterThanOrEqual(asideBox!.x);
    expect(panneauBox!.x + panneauBox!.width).toBeLessThanOrEqual(asideBox!.x + asideBox!.width + 1);
    await panneau.getByRole('button', { name: /Pièces/ }).click();
    await expect(tools.getByRole('button', { name: 'Étape 1 — Type' })).toContainText('Pièces');
    await expect(panneau).toHaveCount(0);

    // Recherche produit.
    const input = tools.getByLabel('Rechercher un produit');
    await input.fill('filtre');
    await expect(input).toHaveValue('filtre');
    await tools.getByRole('button', { name: 'Effacer la recherche' }).click();
    await expect(input).toHaveValue('');

    // Bascule KPI / Liste.
    await tools.getByRole('button', { name: 'Mode Liste' }).click();
    await expect(tools.getByRole('button', { name: 'Mode Liste' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.pos-product-liste')).toBeVisible();
    await tools.getByRole('button', { name: 'Mode KPI' }).click();
    await expect(tools.getByRole('button', { name: 'Mode KPI' })).toHaveAttribute('aria-pressed', 'true');

    // Menu compte.
    await tools.getByRole('button', { name: /^Menu du compte de/ }).click();
    const menu = tools.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Mon compte/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Notifications/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Paramètres/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Déconnexion/ })).toBeVisible();
    await page.mouse.click(900, 500);
    await expect(menu).toHaveCount(0);
  });

  test('la sidebar se réduit puis se déploie sans perdre les commandes', async ({ page }) => {
    await ouvrirPos(page);
    const aside = page.locator('aside.app-sidebar').first();
    await outilsSidebar(page).getByRole('button', { name: 'Réduire le menu' }).click();
    await expect(aside).toHaveClass(/is-collapsed/);
    await expect.poll(async () => Math.round((await aside.boundingBox())?.width ?? 0)).toBeLessThanOrEqual(80);
    await expect(outilsSidebar(page).getByText('AUTO POS', { exact: true })).toHaveCount(0);

    await outilsSidebar(page).getByRole('button', { name: 'Développer le menu' }).click();
    await expect(aside).not.toHaveClass(/is-collapsed/);
    await expect.poll(async () => Math.round((await aside.boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(288);
    await expect(outilsSidebar(page).getByText('AUTO POS', { exact: true })).toBeVisible();
  });
});

test.describe('Point de vente — desktop intermédiaire (1024–1279 px)', () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test('la barre de paiement fixe ne recouvre pas la sidebar', async ({ page }) => {
    await ouvrirPos(page);
    const asideBox = await page.locator('aside.app-sidebar').first().boundingBox();
    const bar = page.getByTestId('pos-bottom-bar');
    await expect(bar).toBeVisible();
    const barBox = await bar.boundingBox();
    expect(barBox!.x).toBeGreaterThanOrEqual(asideBox!.x + asideBox!.width - 1);
    const dims = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(dims.scroll).toBeLessThanOrEqual(dims.client);
  });
});

test.describe('Point de vente — tablette et smartphone (< 1024 px)', () => {
  for (const vp of [
    { name: 'tablette-768', width: 768, height: 1024 },
    { name: 'mobile-390', width: 390, height: 844 },
  ]) {
    test(`${vp.name} : en-tête et filtres restent inline, sans sidebar desktop`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await ouvrirPos(page);

      await expect(page.locator('aside.app-sidebar').first()).toBeHidden();
      await expect(outilsSidebar(page)).toHaveCount(0);
      const header = page.locator('section[aria-label="Point de Vente"] > header');
      await expect(header).toBeVisible();
      await expect(header.getByText('AUTO DYALI', { exact: true })).toBeVisible();
      await expect(header.getByText('AUTO POS', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Rechercher un produit')).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Étape 1 — Type' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Étape 2 — Marque' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Étape 3 — Modèle ou désignation' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Mode KPI' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Mode Liste' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Actualiser le catalogue' })).toBeVisible();

      // En deçà de lg, le champ de recherche reste dans la limite globale
      // de 151 px (règle de vérification globale du contenu).
      const searchBox = await page.locator('section[aria-label="Point de Vente"] label.maquette-search').boundingBox();
      expect(searchBox!.width).toBeGreaterThan(100);
      expect(searchBox!.width).toBeLessThanOrEqual(152);

      const dims = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(dims.scroll).toBeLessThanOrEqual(dims.client);
    });
  }
});

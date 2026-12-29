import { test, expect, type Page } from '@playwright/test';
import { mockLogin } from './fixtures/responsive-fixtures';

/**
 * Point de vente — barre supérieure AUTO DYALI AUTO POS.
 *
 * AUTHENTIFICATION SIMULÉE + DONNÉES FICTIVES (aucun appel réel).
 * Vérifie que le logo, l'établissement, les notifications, le compte, les
 * combos Type / Marque / Modèle, la recherche et les modes KPI / Liste /
 * Actualiser sont regroupés dans la barre portant le logo, avec plus de
 * largeur, sans déplacer le reste du POS (catalogue, scan, panier,
 * main-d'œuvre, paiement).
 */

async function ouvrirPos(page: Page) {
  await mockLogin(page, 'manager');
  await page.goto('/tableau-de-bord/point-de-vente/');
  await page.waitForFunction(() => document.body.innerText.includes('AUTO POS'), undefined, { timeout: 20_000 });
  await page.waitForSelector('.pos-product-card', { timeout: 15_000 });
}

test.describe('POS — barre supérieure AUTO DYALI AUTO POS (desktop ≥ 1280 px)', () => {
  test.setTimeout(90_000);

  test('regroupe logo, établissement, notifications, compte, combos, recherche et modes dans la barre', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await ouvrirPos(page);

    const header = page.locator('header.pos-topbar');
    await expect(header).toBeVisible();

    // Identité + établissement + notifications + compte.
    await expect(header.getByText('AUTO DYALI', { exact: true })).toBeVisible();
    await expect(header.getByText('AUTO POS', { exact: true })).toBeVisible();
    await expect(header.getByText(/partenaire automobile de confiance/i)).toBeVisible();
    await expect(header.getByTitle('Atelier Centre')).toBeVisible();
    await expect(header.getByRole('link', { name: /Notifications/i })).toBeVisible();
    await expect(header.getByRole('button', { name: /Manager Test/i })).toBeVisible();

    // Combos, recherche et modes sont dans la barre (plus dans le corps).
    for (const label of ['Étape 1 — Type', 'Étape 2 — Marque', 'Étape 3 — Modèle ou désignation']) {
      await expect(header.getByRole('button', { name: label })).toBeVisible();
    }
    const search = header.getByLabel('Rechercher un produit');
    await expect(search).toBeVisible();
    await expect(header.getByRole('button', { name: 'Mode KPI' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Mode Liste' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Actualiser le catalogue' })).toBeVisible();

    const mesures = await page.evaluate(() => {
      const box = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) };
      };
      const hdr = document.querySelector('header.pos-topbar');
      return {
        docScroll: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        header: box(hdr),
        search: box(document.querySelector('header.pos-topbar label.maquette-search')),
        searchInput: box(document.querySelector('header.pos-topbar label.maquette-search input')),
        combos: Array.from(document.querySelectorAll('header.pos-topbar .pos-filter-combo > .champ')).map((e) => box(e)!.w),
        mainOeuvreDansHeader: !!document.querySelector('section[aria-label="Main-d\'œuvre de réparation"]')?.closest('header'),
        mainOeuvre: box(document.querySelector('section[aria-label="Main-d\'œuvre de réparation"]')),
        scan: box(document.querySelector('[data-testid="pos-scan-bar"]')),
        cart: box(document.querySelector('[data-testid="pos-cart"]')),
        grille: box(document.querySelector('.pos-product-grid')),
        filtresDansCorps: !!document.querySelector('section[aria-label="Point de Vente"] > div .pos-filter-combo'),
      };
    });

    expect(mesures.docScroll).toBe(mesures.innerWidth);
    expect(mesures.header!.w).toBeGreaterThan(1000);
    // Recherche et combos nettement plus larges que l'ancien plafond 151 px.
    expect(mesures.searchInput!.w).toBeGreaterThan(250);
    expect(mesures.search!.w).toBeGreaterThan(280);
    expect(mesures.combos.length).toBe(3);
    expect(mesures.combos.every((w) => w > 160)).toBe(true);
    // Le reste du POS n'est pas déplacé : la main-d'œuvre reste en bas de la
    // colonne catalogue, hors barre ; scan et panier restent à droite.
    expect(mesures.mainOeuvreDansHeader).toBe(false);
    expect(mesures.filtresDansCorps).toBe(false);
    expect(mesures.mainOeuvre!.y).toBeGreaterThan(mesures.grille!.y);
    expect(mesures.mainOeuvre!.bottom).toBeGreaterThan(700);
    expect(mesures.scan!.x).toBeGreaterThan(mesures.grille!.x + mesures.grille!.w - 1);
    expect(mesures.cart!.x).toBe(mesures.scan!.x);

    await page.screenshot({ path: 'test-results/pos-topbar-premium-1366.png' });
  });

  test('combos, recherche, modes et menu compte restent pleinement fonctionnels', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ouvrirPos(page);
    const header = page.locator('header.pos-topbar');

    // Combo Type : ouverture, sélection d'une catégorie, filtrage du catalogue.
    await header.getByRole('button', { name: 'Étape 1 — Type' }).click();
    const panneau = header.locator('.combo-panneau');
    await expect(panneau).toBeVisible();
    await panneau.getByRole('button', { name: /Filtres/ }).click();
    await expect(page.locator('.pos-product-card').filter({ hasText: 'Filtre à huile MANN' })).toBeVisible();
    await expect(page.locator('.pos-product-card').filter({ hasText: 'Plaquettes de frein BOSCH' })).toHaveCount(0);
    await header.getByRole('button', { name: 'Étape 1 — Type' }).click();
    await header.locator('.combo-panneau').getByRole('button', { name: /Tous types/ }).click();
    await expect(page.locator('.pos-product-card').filter({ hasText: 'Plaquettes de frein BOSCH' })).toBeVisible();

    // Recherche : filtrage temps réel puis effacement.
    const recherche = header.getByLabel('Rechercher un produit');
    await recherche.fill('MANN');
    await expect(page.locator('.pos-product-card').filter({ hasText: 'Filtre à huile MANN' })).toBeVisible();
    await expect(page.locator('.pos-product-card').filter({ hasText: 'Plaquettes de frein BOSCH' })).toHaveCount(0);
    await header.getByRole('button', { name: 'Effacer la recherche' }).click();
    await expect(recherche).toHaveValue('');

    // Modes KPI / Liste / Actualiser.
    await header.getByRole('button', { name: 'Mode Liste' }).click();
    await expect(header.getByRole('button', { name: 'Mode Liste' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.pos-product-liste')).toBeVisible();
    await header.getByRole('button', { name: 'Mode KPI' }).click();
    await expect(header.getByRole('button', { name: 'Mode KPI' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.pos-product-grid')).toBeVisible();
    await header.getByRole('button', { name: 'Actualiser le catalogue' }).click();

    // Menu compte (fermeture par clic sur le voile extérieur).
    await header.getByRole('button', { name: /Manager Test/i }).click();
    await expect(header.getByRole('menu')).toBeVisible();
    await expect(header.getByRole('menuitem', { name: /Mon compte/ })).toBeVisible();
    await page.locator('div.fixed.inset-0.z-40').click({ position: { x: 5, y: 5 } });
    await expect(header.getByRole('menu')).toHaveCount(0);
  });
});

test.describe('POS — barre supérieure : desktop intermédiaire, tablette et mobile', () => {
  test.setTimeout(120_000);

  for (const vp of [
    { name: 'desktop-1024', width: 1024, height: 768, searchMin: 400, comboMin: 200 },
    { name: 'tablette-768', width: 768, height: 1024, searchMin: 400, comboMin: 200 },
    { name: 'mobile-390', width: 390, height: 844, searchMin: 140, comboMin: 300 },
  ]) {
    test(`${vp.name} : contrôles dans la barre, aucune régression de largeur ni débordement`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await ouvrirPos(page);

      const header = page.locator('header.pos-topbar');
      await expect(header).toBeVisible();
      await expect(header.getByText('AUTO POS', { exact: true })).toBeVisible();
      await expect(header.getByRole('button', { name: 'Étape 1 — Type' })).toBeVisible();
      await expect(header.getByLabel('Rechercher un produit')).toBeVisible();
      await expect(header.getByRole('button', { name: 'Mode KPI' })).toBeVisible();

      const mesures = await page.evaluate(() => {
        const box = (el: Element | null) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        };
        return {
          docScroll: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          header: box(document.querySelector('header.pos-topbar')),
          searchInput: box(document.querySelector('header.pos-topbar label.maquette-search input')),
          combos: Array.from(document.querySelectorAll('header.pos-topbar .pos-filter-combo > .champ')).map((e) => box(e)!.w),
          mainOeuvreDansHeader: !!document.querySelector('section[aria-label="Main-d\'œuvre de réparation"]')?.closest('header'),
          mainOeuvrePresente: !!document.querySelector('section[aria-label="Main-d\'œuvre de réparation"]'),
          barrePaiement: !!document.querySelector('.maquette-pos .fixed.inset-x-0.bottom-0'),
        };
      });

      expect(mesures.docScroll).toBe(mesures.innerWidth);
      const largeurContenu = vp.width >= 1024 ? vp.width - 230 : vp.width;
      expect(mesures.header!.w).toBeGreaterThanOrEqual(largeurContenu - 1);
      expect(mesures.searchInput!.w).toBeGreaterThanOrEqual(vp.searchMin);
      expect(mesures.combos.length).toBe(3);
      expect(mesures.combos.every((w) => w >= vp.comboMin)).toBe(true);
      expect(mesures.mainOeuvreDansHeader).toBe(false);
      expect(mesures.mainOeuvrePresente).toBe(true);
      expect(mesures.barrePaiement).toBe(true);
    });
  }
});

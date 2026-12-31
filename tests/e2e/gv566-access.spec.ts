import { test, expect, type Page } from '@playwright/test';
import { mockLoginAs } from './mock-supabase';

const SIDEBAR = 'aside#menu-super-admin';

/**
 * Les deux accès directs existent volontairement à deux endroits distincts :
 *   1. la sidebar Super Admin (même élément unique que le tiroir mobile) ;
 *   2. les cartes « Acces directs » du tableau de bord.
 * On scope donc chaque assertion à son emplacement pour vérifier l'unicité
 * réelle sans compter deux emplacements légitimes comme un doublon.
 */
function cartesAccesDirects(page: Page) {
  return page
    .locator('main section')
    .filter({ has: page.getByRole('heading', { name: 'Acces directs' }) });
}

test.describe('GV5 §66 — acces directs WhatsApp / Chatbot', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockLoginAs(page, 'saas_admin');
  });

  test('sidebar contient WhatsApp Business et Chatbot IA une seule fois', async ({ page }) => {
    await page.goto('/super-admin/');
    const sidebar = page.locator(SIDEBAR);
    await expect(sidebar.getByRole('link', { name: 'WhatsApp Business', exact: true })).toHaveCount(1);
    await expect(sidebar.getByRole('link', { name: 'Chatbot IA', exact: true })).toHaveCount(1);

    // Le dashboard expose ses deux cartes d'accès direct, une seule fois chacune.
    const cartes = cartesAccesDirects(page);
    await expect(cartes.getByRole('link', { name: /WhatsApp Business/ })).toHaveCount(1);
    await expect(cartes.getByRole('link', { name: /Chatbot IA/ })).toHaveCount(1);
  });

  test('dashboard affiche les cartes d acces direct avec etat honnete', async ({ page }) => {
    await page.goto('/super-admin/');
    await expect(page.getByText('Non configure', { exact: true })).toBeVisible();
  });

  test('navigation WhatsApp Business fonctionne', async ({ page }) => {
    await page.goto('/super-admin/');
    await page
      .locator(SIDEBAR)
      .getByRole('link', { name: 'WhatsApp Business', exact: true })
      .click();
    await expect(page).toHaveURL(/\/super-admin\/whatsapp/);
  });

  test('navigation Chatbot IA fonctionne', async ({ page }) => {
    await page.goto('/super-admin/');
    await page
      .locator(SIDEBAR)
      .getByRole('link', { name: 'Chatbot IA', exact: true })
      .click();
    await expect(page).toHaveURL(/\/super-admin\/chatbot/);
  });

  test('acces directs visibles en mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/super-admin/');

    // Les cartes du dashboard restent visibles sans ouvrir le menu.
    const cartes = cartesAccesDirects(page);
    await expect(cartes.getByRole('link', { name: /WhatsApp Business/ })).toBeVisible();
    await expect(cartes.getByRole('link', { name: /Chatbot IA/ })).toBeVisible();

    // Le tiroir mobile (même aside unique) expose chaque accès une seule fois.
    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
    const sidebar = page.locator(SIDEBAR);
    const lienWhatsApp = sidebar.getByRole('link', { name: 'WhatsApp Business', exact: true });
    const lienChatbot = sidebar.getByRole('link', { name: 'Chatbot IA', exact: true });
    await expect(lienWhatsApp).toHaveCount(1);
    await expect(lienChatbot).toHaveCount(1);
    await expect(lienWhatsApp).toBeVisible();
    await expect(lienChatbot).toBeVisible();
  });
});

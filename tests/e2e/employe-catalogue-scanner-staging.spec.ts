import { test, expect, type Page } from '@playwright/test';

/**
 * Chantier 2 (complément) — Catalogue STOCK 22 catégories + scanner QR/code-barres
 * dans l'ajout de pièces de l'intervention Employé (Staging, données de test).
 *
 * Couvre :
 *  • les 22 catégories techniques (source unique CATEGORIES_BDD) dans le filtre ;
 *  • la recherche (désignation/référence/code) et l'affichage désignation,
 *    référence, catégorie, prix, disponibilité ;
 *  • le mode douchette HID (burst clavier + Enter) : code CONNU (code-barres
 *    EAN-13 du produit de test, puis contenu type QR = référence/SKU) et code
 *    INCONNU (aucun produit créé, message explicite) ;
 *  • le mode caméra : gestion propre du refus d'accès en environnement sans
 *    caméra (message « Caméra indisponible », aucune erreur bloquante) ;
 *  • l'ajout confirmé puis l'augmentation de quantité d'un produit déjà présent
 *    (RPC serveur : quantité + stock contrôlés, aucune sortie de stock ici) ;
 *  • le tactile : captures portrait + paysage, zones larges.
 *
 * Prérequis Staging : E2E_TEST_* + produit de test avec code-barres EAN-13
 * (4006381333931) sur l'établissement c4d48b05.
 *
 * Fixture Staging : le stock de ce produit est consommé par les encaissements
 * des tests caissier (la déduction n'existe qu'à l'encaissement). Quand il est
 * à 0, l'ajout/l'augmentation sont remplacés par la vérification des garde-fous
 * de rupture et le test est annoté (`fixture`).
 *
 * Preuves : tests/e2e/evidence/employe-catalogue-scanner/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/employe-catalogue-scanner';
const CODE_BARRES_TEST = '4006381333931';
const SKU_TEST = 'ACH-E2E206209';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

test.describe('Employé — catalogue 22 catégories + scanner (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS, 'Compte E2E requis : E2E_TEST_EMAIL/PASSWORD (.env.playwright.local)');

  test('catégories, recherche, douchette connu/inconnu, caméra gérée, ajout + quantité', async ({ page }) => {
    test.setTimeout(300_000);
    page.on('dialog', (d) => { void d.accept(); });
    const RUN = Date.now().toString().slice(-6);
    const MOTIF = `Motif Catalogue Scanner ${RUN}`;

    // ---------- EMPLOYÉ : fiche intervention ----------
    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/nouvelle/');
    await page.getByRole('heading', { name: /nouvelle intervention/i }).waitFor({ timeout: 30_000 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);
    await page.getByRole('button', { name: /créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });
    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 60_000 });

    // ---------- 1. Les 22 catégories techniques ----------
    const catSelect = page.getByLabel('Catégorie du catalogue STOCK');
    await expect(catSelect).toBeVisible({ timeout: 15_000 });
    const nbOptions = await catSelect.locator('option').count();
    expect(nbOptions, '1 option « Toutes » + 22 catégories BDD').toBe(23);
    await catSelect.selectOption('piece');
    const prodSelect = page.getByLabel(/Produit catalogue/i);
    await expect(prodSelect).toBeVisible();

    // ---------- 2. Recherche + affichage (désignation, réf, catégorie, prix, dispo) ----------
    const search = page.getByLabel('Rechercher un produit du catalogue STOCK');
    await search.fill('ACH2');
    const liste = page.getByRole('list', { name: 'Produits du catalogue STOCK' });
    await expect(liste.getByText(/TEST_ACHAT2/).first()).toBeVisible({ timeout: 15_000 });
    await expect(liste.getByText(/Réf ACH2-E2E249215/).first()).toBeVisible();
    // Disponibilité affichée (le stock Staging peut être à 0 après les
    // encaissements des tests caissier : la déduction n'existe qu'à l'encaissement).
    await expect(liste.getByText(/stock \d+|rupture/i).first()).toBeVisible();
    await search.fill('zzz-introuvable-999');
    await expect(page.getByText(/Aucun produit ne correspond/).first()).toBeVisible({ timeout: 15_000 });
    await search.fill('');
    await catSelect.selectOption('');

    // ---------- 3. Douchette : code inconnu → aucun produit créé ----------
    await page.locator('h1').first().click();
    await page.keyboard.type('0000000000000', { delay: 3 });
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('alert').filter({ hasText: /inconnu/i }).first(),
      'code inconnu : message explicite',
    ).toBeVisible({ timeout: 20_000 });

    // ---------- 4. Douchette : code-barres connu → fiche ----------
    await page.keyboard.type(CODE_BARRES_TEST, { delay: 3 });
    await page.keyboard.press('Enter');
    await expect(page.getByText(new RegExp(`Code-barres : ${CODE_BARRES_TEST}`)).first(), 'fiche du produit scanné').toBeVisible({ timeout: 20_000 });

    // Le stock du produit de test peut être à 0 (consommé par les encaissements
    // des tests caissier) : le parcours d'ajout n'est exercé que si du stock
    // existe, sinon les garde-fous de rupture sont vérifiés.
    const ficheTexte = await page.locator('.iv-section').filter({ hasText: CODE_BARRES_TEST }).first().innerText();
    const stockMatch = ficheTexte.match(/En stock : (\d+)/);
    const stockDisponible = stockMatch ? Number(stockMatch[1]) > 0 : false;
    if (!stockDisponible) {
      test.info().annotations.push({
        type: 'fixture',
        description:
          'Staging : produit de test en rupture — ajout/augmentation non exercés (garde-fous de rupture vérifiés).',
      });
      await expect(page.getByText(/Rupture de stock/i).first()).toBeVisible();
      await expect(page.getByRole('button', { name: /Confirmer l'ajout/ })).toBeDisabled();
    } else {
      // ---------- 4bis. Ajout confirmé ----------
      await page.getByRole('button', { name: /Confirmer l'ajout/ }).click();
      await expect(page.getByText(/Pièce · Qté 1/).first(), 'ligne pièce ajoutée').toBeVisible({ timeout: 20_000 });

      // ---------- 5. Re-scan du même produit → augmentation de quantité ----------
      await page.keyboard.type(CODE_BARRES_TEST, { delay: 3 });
      await page.keyboard.press('Enter');
      const augmenter = page.getByRole('button', { name: /augmenter à 2/ });
      await expect(augmenter, 'proposition d augmentation de quantité').toBeVisible({ timeout: 20_000 });
      await augmenter.click();
      await expect(page.getByText(/Pièce · Qté 2/).first(), 'quantité augmentée côté serveur').toBeVisible({ timeout: 20_000 });
    }

    // ---------- 6. Contenu type QR (référence/SKU) → même fiche ----------
    // Focus hors champ éditable pour que l'écouteur HID global capture le burst.
    await page.locator('h1').first().click();
    await page.keyboard.type(SKU_TEST, { delay: 3 });
    await page.keyboard.press('Enter');
    await expect(page.getByText(new RegExp(`Référence : ${SKU_TEST}`)).first(), 'QR/réf identifié').toBeVisible({ timeout: 20_000 });

    // ---------- 7. Caméra : refus d'accès propre en environnement sans caméra ----------
    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await expect(page.getByText(/Caméra indisponible/).first(), 'gestion du refus caméra').toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Fermer le scanner' }).last().click();

    // ---------- 8. Tactile : portrait + paysage ----------
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/01-catalogue-scanner-portrait.png`, fullPage: true });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.screenshot({ path: `${EVIDENCE}/02-catalogue-scanner-paysage.png`, fullPage: true });
  });
});

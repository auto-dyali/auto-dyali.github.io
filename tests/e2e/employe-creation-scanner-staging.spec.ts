import { test, expect, type Page } from '@playwright/test';

/**
 * Chantier 2 (phase 2) — Création d'intervention Employé : scanner EAN intégré
 * AU MOMENT de la création (sans terminer la fiche puis changer de page),
 * catalogue STOCK unique (22 catégories officielles), quantité contrôlée,
 * aucun stock décrémenté avant encaissement, et absence du doublon de bouton
 * « Nouvelle intervention » sur le tableau de bord Employé.
 *
 * Couvre :
 *  • doublon : /employe/ et /employe/interventions/ n'exposent plus qu'un CTA
 *    de création (+ le lien de navigation) — le bouton dupliqué de la barre du
 *    dashboard a été retiré ; le bouton conservé mène au bon parcours ;
 *  • scanner : douchette HID (burst clavier + Enter) avec code CONNU
 *    (EAN-13) et code INCONNU (message explicite, aucun produit créé) ;
 *  • fiche produit : désignation, référence, catégorie officielle, prix, stock ;
 *  • ajout + produit déjà présent → augmentation de quantité (une seule ligne) ;
 *  • quantité > stock refusée ; quantité invalide refusée ;
 *  • 22 catégories officielles (CATEGORIES_BDD) dans le filtre ;
 *  • enregistrement de la fiche avec la pièce scannée, puis rechargement :
 *    le STOCK n'a PAS été décrémenté (déduction uniquement à l'encaissement) ;
 *  • responsive/tactile : desktop, tablette et smartphone (portrait/paysage),
 *    zones tactiles ≥ 44 px, scanner accessible sans défilement caché.
 *
 * Prérequis Staging : E2E_TEST_EMAIL / E2E_TEST_PASSWORD (.env.playwright.local)
 * et le produit de test dont le code-barres EAN-13 est 4006381333931.
 *
 * Fixture Staging : le stock de ce produit de test est consommé par les
 * encaissements des tests caissier (`interventions-caissier-*`) — la déduction
 * n'existant qu'à l'encaissement, c'est la preuve même du règle métier. Quand
 * le stock est à 0, le parcours d'ajout/augmentation est remplacé par la
 * vérification des garde-fous de rupture et le test est annoté (`fixture`).
 * Pour réarmer le fixture : remettre le stock du produit
 * `ACH2-E2E249215` (établissement « Test Établissement SILVER »).
 *
 * Preuves : tests/e2e/evidence/employe-creation-scanner/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/employe-creation-scanner';
const CODE_BARRES_TEST = '4006381333931';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

/** Focus hors champ éditable pour que l'écouteur HID global capture le burst. */
async function focusHorsChamp(page: Page) {
  await page.locator('h1').first().click();
}

async function scannerCode(page: Page, code: string) {
  await focusHorsChamp(page);
  await page.keyboard.type(code, { delay: 3 });
  await page.keyboard.press('Enter');
}

async function nombreStock(page: Page): Promise<number> {
  const texte = await page
    .locator('[aria-label="Fiche du produit identifié"]')
    .first()
    .innerText();
  const m = texte.match(/En stock : (\d+)/);
  if (m) return Number(m[1]);
  // « Rupture de stock » = stock 0 (le fixture Staging peut être épuisé par les
  // encaissements des tests caissier : la déduction n'a lieu qu'à cet instant).
  return /Rupture de stock/i.test(texte) ? 0 : -1;
}

test.describe('Employé — création + scanner EAN + dashboard sans doublon (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS, 'Compte E2E requis : E2E_TEST_EMAIL/PASSWORD (.env.playwright.local)');

  test('doublon retiré, scan connu/inconnu, quantité contrôlée, stock inchangé, responsive', async ({ page }) => {
    test.setTimeout(420_000);
    page.on('dialog', (d) => { void d.accept(); });
    const RUN = Date.now().toString().slice(-6);
    const MOTIF = `Motif Creation Scanner ${RUN}`;

    // ---------- 0. Doublon du bouton de création sur le dashboard Employé ----------
    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/');
    await expect(page.getByRole('heading', { name: /Bonjour/i }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.ivd-root').first(), 'dashboard chargé').toBeVisible({ timeout: 30_000 });

    const liensCreation = page.getByRole('link', { name: /nouvelle intervention/i });
    // Navigation + CTA d'en-tête : le bouton dupliqué de la barre du dashboard
    // (classe ivd-new-link) a été retiré — un seul CTA de création sur la page.
    await expect
      .poll(async () => liensCreation.count(), { timeout: 30_000 })
      .toBe(2);
    await expect(page.locator('.ivd-new-link'), 'aucun bouton dupliqué dans le dashboard').toHaveCount(0);

    // Le bouton conservé mène au bon parcours.
    const cta = page.locator('header').getByRole('link', { name: /nouvelle intervention/i });
    await expect(cta).toHaveAttribute('href', '/employe/interventions/nouvelle/');
    await cta.click();
    await page.waitForURL(/\/employe\/interventions\/nouvelle\/?$/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Nouvelle intervention' })).toBeVisible({ timeout: 30_000 });

    // ---------- 1. Réception minimale ----------
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);

    // ---------- 2. Scanner : bloc présent dès la création ----------
    await expect(
      page.getByText(/Scanner un produit/i).first(),
      'scanner accessible sans terminer la création',
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Code-barres ou QR').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Scanner avec la caméra' }).first()).toBeVisible();
    // Le catalogue STOCK doit être chargé avant toute lecture.
    await expect(
      page.getByRole('list', { name: 'Produits du catalogue STOCK' }).locator('[role="listitem"]').first(),
      'catalogue STOCK chargé',
    ).toBeVisible({ timeout: 30_000 });

    // ---------- 3. Code inconnu → message explicite, aucun produit créé ----------
    await scannerCode(page, '0000000000000');
    await expect(
      page.getByRole('alert').filter({ hasText: /inconnu/i }).first(),
      'code inconnu : message explicite',
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[aria-label="Fiche du produit identifié"]')).toHaveCount(0);

    // ---------- 4. Code connu (EAN-13) → fiche produit complète ----------
    await scannerCode(page, CODE_BARRES_TEST);
    const fiche = page.locator('[aria-label="Fiche du produit identifié"]').first();
    await expect(fiche, 'fiche du produit scanné').toBeVisible({ timeout: 20_000 });
    await expect(fiche).toContainText(/Référence :/);
    await expect(fiche).toContainText(/Code-barres :/);
    await expect(fiche).toContainText(/En stock : \d+|Rupture de stock/);
    await expect(fiche).toContainText(/DH/);
    const stockAvant = await nombreStock(page);
    expect(stockAvant, 'stock du produit de test lu').toBeGreaterThanOrEqual(0);

    // ---------- 5. Quantité invalide refusée (toujours) ----------
    const qtyInput = page.getByLabel('Quantité à ajouter');
    const boutonAjout = page.getByRole('button', { name: /Ajouter à l'intervention|Augmenter la quantité/ });
    await qtyInput.fill('0');
    await expect(boutonAjout, 'quantité 0 : ajout désactivé').toBeDisabled();
    await qtyInput.fill('1');

    // Le produit de test Staging peut être en rupture (le stock est consommé
    // par les encaissements des tests caissier — la déduction n'existe qu'à
    // l'encaissement). Le parcours d'ajout complet n'est exercé que si du
    // stock existe ; sinon les garde-fous de rupture sont vérifiés.
    const stockDisponible = stockAvant > 0;
    let pieceAjouee = false;

    if (!stockDisponible) {
      test.info().annotations.push({
        type: 'fixture',
        description:
          'Staging : produit de test en rupture de stock — parcours d\'ajout/augmentation non exercé (garde-fous de rupture vérifiés à la place).',
      });
      await expect(fiche).toContainText(/Rupture de stock/i);
      await expect(boutonAjout, 'rupture : ajout désactivé').toBeDisabled();
      await expect(
        page.getByRole('button', { name: /Sélectionner/ }).first(),
        'liste : sélection désactivée en rupture',
      ).toBeDisabled();
      await page.getByRole('button', { name: /Fermer la fiche/ }).click();
    } else {
      // ---------- 6. Ajout à l'intervention ----------
      await boutonAjout.click();
      await expect(page.getByText(/ajouté à l'intervention/i).first(), 'ajout confirmé').toBeVisible({ timeout: 20_000 });
      const lignes = page.locator('.iv-lines .iv-line');
      await expect(lignes.first()).toBeVisible({ timeout: 20_000 });
      await expect(lignes).toHaveCount(1);
      pieceAjouee = true;

      // ---------- 7. Re-scan du même produit → augmentation (pas de 2e ligne) ----------
      // L'anti-doublon de ScanChamp ignore une relecture identique < 1500 ms :
      // on laisse passer ce délai comme le ferait un opérateur réel.
      await page.waitForTimeout(1600);
      await scannerCode(page, CODE_BARRES_TEST);
      await expect(fiche.first(), 'fiche réaffichée').toBeVisible({ timeout: 20_000 });
      const augmenter = page.getByRole('button', { name: /Augmenter la quantité/ });
      await expect(augmenter, 'proposition d augmentation de quantité').toBeVisible({ timeout: 20_000 });
      await augmenter.click();
      await expect(page.getByText(/quantité portée à 2/i).first(), 'quantité portée').toBeVisible({ timeout: 20_000 });
      await expect(lignes, 'une seule ligne (pas de doublon)').toHaveCount(1);
      await expect(lignes.first()).toContainText(/Sous-total/);

      // ---------- 8. Quantité > stock refusée ----------
      await page.waitForTimeout(1600); // anti-doublon ScanChamp (1500 ms)
      await scannerCode(page, CODE_BARRES_TEST);
      await expect(fiche.first(), 'fiche réouverte pour le contrôle stock').toBeVisible({ timeout: 20_000 });
      await qtyInput.fill(String(stockAvant + 5));
      await expect(
        page.getByRole('alert').filter({ hasText: /Stock insuffisant/i }).first(),
        'quantité supérieure au stock refusée',
      ).toBeVisible({ timeout: 20_000 });
      await expect(boutonAjout, 'stock insuffisant : ajout désactivé').toBeDisabled();
      await page.getByRole('button', { name: /Fermer la fiche/ }).click();
    }

    // ---------- 9. Les 22 catégories officielles du STOCK ----------
    const catSelect = page.getByLabel('Catégorie du catalogue STOCK');
    await expect(catSelect).toBeVisible({ timeout: 15_000 });
    await expect(catSelect.locator('option')).toHaveCount(23); // « Toutes » + 22 catégories BDD
    await catSelect.selectOption('piece');
    await expect(page.getByRole('list', { name: 'Produits du catalogue STOCK' })).toBeVisible();
    await catSelect.selectOption('');

    // ---------- 10. Enregistrement de la fiche ----------
    await page.getByRole('button', { name: /Créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });
    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card, 'fiche créée').toBeVisible({ timeout: 30_000 });
    await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 60_000 });
    if (pieceAjouee) {
      const detail = page.locator('.iv-line', { hasText: /Pièce · Qté 2/ }).first();
      await expect(detail, 'pièce scannée enregistrée avec sa quantité').toBeVisible({ timeout: 30_000 });
    }
    await page.screenshot({ path: `${EVIDENCE}/01-detail-apres-creation.png`, fullPage: true });

    // ---------- 11. STOCK inchangé (aucune déduction avant encaissement) ----------
    await page.goto('/employe/interventions/nouvelle/');
    await expect(page.getByRole('heading', { name: 'Nouvelle intervention' })).toBeVisible({ timeout: 30_000 });
    // Attente que le catalogue STOCK soit chargé (une lecture trop rapide est
    // refusée avec un message explicite, jamais « inconnu » à tort).
    await expect(
      page.getByRole('list', { name: 'Produits du catalogue STOCK' }).locator('[role="listitem"]').first(),
      'catalogue STOCK chargé',
    ).toBeVisible({ timeout: 30_000 });
    await scannerCode(page, CODE_BARRES_TEST);
    await expect(page.locator('[aria-label="Fiche du produit identifié"]').first()).toBeVisible({ timeout: 20_000 });
    const stockApres = await nombreStock(page);
    expect(stockApres, 'stock identique avant/après (aucune déduction à la création)').toBe(stockAvant);

    // ---------- 12. Responsive / tactile ----------
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `${EVIDENCE}/02-creation-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.screenshot({ path: `${EVIDENCE}/03-creation-tablette-portrait.png`, fullPage: true });
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.screenshot({ path: `${EVIDENCE}/04-creation-tablette-paysage.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/05-creation-smartphone-portrait.png`, fullPage: true });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.screenshot({ path: `${EVIDENCE}/06-creation-smartphone-paysage.png`, fullPage: true });

    // Zones tactiles : boutons du scanner et du formulaire ≥ 44 px de haut.
    const tropPetites = await page
      .locator('.iv-btn, .iv-input, button[aria-label="Scanner avec la caméra"]')
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.height < 44;
          })
          .map((el) => `${el.tagName}.${el.className}`.slice(0, 80)),
      );
    expect(tropPetites, 'zones tactiles >= 44px').toEqual([]);
  });
});

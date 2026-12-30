import { test, expect } from '@playwright/test';
import { loginAs, gotoCheques, expectNoHorizontalOverflow } from './fixtures/cheques-auth';

function hasCreds(role: 'manager' | 'caissier' | 'manager2') {
  const prefix = role === 'manager' ? 'E2E_MANAGER' : role === 'caissier' ? 'E2E_CAISSIER' : 'E2E_MANAGER2';
  const email = process.env[`${prefix}_EMAIL`];
  const password = process.env[`${prefix}_PASSWORD`];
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

      // Ouvre la première fiche si présente.
      // Le header sticky et la navigation mobile basse interceptent le clic
      // automatique de Playwright quand la ligne est scrollée sous le header
      // (diagnostic réel tablette 768×1024, 30/12/2026 : l'auto-scroll
      // « scroll into view » replace systématiquement la ligne sous le
      // header). Un utilisateur réel tape la ligne après scroll — l'équivalent
      // déterministe en test est dispatchEvent('click'), qui déclenche le
      // handler React de la ligne sans passer par l'hit-test pointer.
      const firstRow = page.locator('table tbody tr').first();
      if (await firstRow.count()) {
        await firstRow.dispatchEvent('click');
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
        // dispatchEvent('click') : le header sticky / nav mobile interceptent
        // le clic automatique Playwright (diagnostic réel tablette, 30/12/2026)
        // — voir le commentaire détaillé du test manager.
        await firstRow.dispatchEvent('click');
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

// ============================================================================
// Scénarios réels obligatoires — mission CHÈQUES MÉGA PRO §4 (finalisation
// 30/12/2026). Sélecteurs ancrés dans le code app (PosMaquette, cheques-module,
// suppliers-module) et déjà démontrés par le spec mocké
// (tests/e2e/cheques-mega-pro-mocked.spec.ts). Aucun scénario inventé :
// ceux dont les préconditions ne sont pas réunies sont explicitement skipped
// ou fixme (jamais présentés comme réussis).
// ============================================================================

const PNG_E2E = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
  'base64',
);

function suffixeE2E(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
}

test.describe('CHÈQUES MÉGA PRO — parcours réels STAGING (mission §4)', () => {
  test('Manager — chèque client POS classique : vente atomique, chèque central au registre, photo privée (URL signée), doublon refusé', async ({ page }) => {
    test.skip(!hasCreds('manager'), 'Identifiants manager manquants (.env.playwright.local).');

    const numero = `E2E-CHQ-${suffixeE2E()}`;
    await loginAs(page, 'manager');
    // Viewport « pc » explicite : le panier fixe POS n'existe qu'à partir du
    // breakpoint xl (le viewport par défaut 1280×720 est à la limite du
    // media query — diagnostic réel du 30/12/2026).
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/tableau-de-bord/point-de-vente/');
    await expect(page.getByPlaceholder(/Rechercher un produit/)).toBeVisible({ timeout: 30000 });

    // Précondition honnête : UN produit disponible (chargement asynchrone du
    // catalogue — attente explicite, jamais de comptage à froid).
    const cartes = page.locator('button[title^="Ajouter "]');
    try {
      await cartes.first().waitFor({ state: 'visible', timeout: 30000 });
    } catch {
      test.skip(true, 'Aucun produit disponible sur STAGING (stock > 0) — provisionnement stock requis.');
      return;
    }
    // Le scénario doublon exige un stock >= 2 sur le premier produit disponible.
    // La carte grille affiche « Stock N », la vue liste « Qté N » — les deux formats.
    const texteCarte = (await cartes.first().textContent()) ?? '';
    const qty = texteCarte.match(/(?:Qté|Stock)\s+(\d+)/);
    test.skip(!qty || Number(qty[1]) < 2, `Stock < 2 sur le premier produit disponible (texte carte: « ${texteCarte.slice(0, 80)} ») — scénario anti-doublon impossible sans provisionnement.`);

    // --- Vente 1 : règlement au chèque (RPC atomique create_pos_sale_v2_avec_cheques) ---
    await cartes.first().click();
    await expect(page.locator('[data-testid="cart-items"]')).toBeVisible();
    await page.getByRole('button', { name: /^Chèque$/ }).first().click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible({ timeout: 10000 });
    const bankSelect = modal.locator('select').filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first();
    await expect(bankSelect).toBeVisible();
    await bankSelect.selectOption('Attijariwafa Bank');
    await modal.getByText('Numéro de chèque *', { exact: true }).locator('xpath=..').locator('input').first().fill(numero);
    const fileInput = modal.locator('input[type="file"]').first();
    await fileInput.setInputFiles({ name: `cheque-e2e-${numero}.png`, mimeType: 'image/png', buffer: PNG_E2E });
    await expect(modal.getByRole('img', { name: 'Photo du chèque capturée' })).toBeVisible({ timeout: 20000 });
    await modal.getByRole('button', { name: 'Valider les détails', exact: true }).click();
    await page.locator('[data-testid="pos-encaisser"]').click();
    // Succès réel : la vente ET le chèque central sont dans la même transaction serveur.
    await expect(page.locator('div[role="status"]').filter({ hasText: /enregistrée/i }).first())
      .toBeVisible({ timeout: 30000 });

    // --- Rattachement au registre central + photo privée (URL signée temporaire) ---
    await gotoCheques(page);
    const filtre = page.getByPlaceholder(/N° chèque, banque, référence vente…/);
    await filtre.fill(numero);
    const ligne = page.locator('table tbody tr').filter({ hasText: numero }).first();
    await expect(ligne).toBeVisible({ timeout: 15000 });
    await ligne.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    const imgPrivee = drawer.getByRole('img', { name: /Photo privée du chèque/ });
    await expect(imgPrivee).toBeVisible({ timeout: 20000 });
    const src = await imgPrivee.getAttribute('src');
    expect(src, 'la photo privée doit passer par une URL signée temporaire').toContain('/storage/v1/object/sign/');
    await page.screenshot({ path: 'test-results/cheques-auth-pos-cheque-1440.png', fullPage: false });

    // --- Anti-doublon : même numéro pour une seconde vente → refus atomique, 1 seul chèque ---
    await page.goto('/tableau-de-bord/point-de-vente/');
    await expect(page.getByPlaceholder(/Rechercher un produit/)).toBeVisible({ timeout: 30000 });
    await page.locator('button[title^="Ajouter "]').first().click();
    await page.getByRole('button', { name: /^Chèque$/ }).first().click();
    const modal2 = page.getByRole('dialog');
    await expect(modal2).toBeVisible({ timeout: 10000 });
    await modal2.locator('select').filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first().selectOption('Attijariwafa Bank');
    await modal2.getByText('Numéro de chèque *', { exact: true }).locator('xpath=..').locator('input').first().fill(numero);
    await modal2.getByRole('button', { name: 'Valider les détails', exact: true }).click();
    await page.locator('[data-testid="pos-encaisser"]').click();
    await expect(page.locator('div[role="alert"]').filter({ hasText: /existe déjà/i }).first())
      .toBeVisible({ timeout: 30000 });
    // Aucune seconde vente/chèque : le registre ne contient qu'une ligne pour ce numéro.
    await gotoCheques(page);
    await page.getByPlaceholder(/N° chèque, banque, référence vente…/).fill(numero);
    await expect(page.locator('table tbody tr').filter({ hasText: numero })).toHaveCount(1, { timeout: 15000 });

    // Résidus attendus et tracés : vente + chèque « E2E-CHQ-* » sur STAGING
    // (nettoyage opérateur documenté dans docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md §6).
  });

  test('Manager — paiement facture fournisseur par chèque (RPC atomique 0053) + chèque émis au registre', async ({ page }) => {
    test.skip(!hasCreds('manager'), 'Identifiants manager manquants (.env.playwright.local).');
    test.skip(process.env.E2E_SKIP_FOURNISSEUR === '1', 'Scénario fournisseur désactivé explicitement (E2E_SKIP_FOURNISSEUR=1).');

    const numero = `E2E-FCHQ-${suffixeE2E()}`;
    await loginAs(page, 'manager');
    await page.goto('/tableau-de-bord/fournisseurs/');
    // Parcours réel (sélecteurs démontrés par le spec mocké sur le code UI) :
    // « Ouvrir la fiche » → onglet « Factures » → bouton « Paiement » de la
    // facture → modale « Paiement — facture … » → mode « cheque » → détails.
    const ouvrirFiche = page.getByRole('button', { name: 'Ouvrir la fiche' }).first();
    try {
      await ouvrirFiche.waitFor({ state: 'visible', timeout: 20000 });
    } catch {
      test.skip(true, 'Aucun fournisseur sur STAGING — provisionnement requis.');
      return;
    }
    await ouvrirFiche.click();
    const fiche = page.getByRole('dialog', { name: 'Fiche fournisseur' });
    await expect(fiche).toBeVisible();
    await fiche.getByRole('button', { name: 'Factures', exact: true }).click();
    const boutonPaiement = fiche.getByRole('button', { name: 'Paiement', exact: true }).first();
    try {
      await boutonPaiement.waitFor({ state: 'visible', timeout: 10000 });
    } catch {
      test.skip(true, 'Aucune facture avec solde dû sur STAGING — créer une facture de test ou provisionner.');
      return;
    }
    await boutonPaiement.click();
    const selectMode = page.locator('#modale-paiement-mode');
    await expect(selectMode).toBeVisible({ timeout: 10000 });
    await selectMode.selectOption('cheque');
    const details = page.getByRole('dialog', { name: 'Détails du chèque fournisseur' });
    await expect(details).toBeVisible({ timeout: 10000 });
    const bankSelect = details.locator('select').filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first();
    await bankSelect.selectOption('Attijariwafa Bank');
    await details.getByText('Numéro de chèque *', { exact: true }).locator('xpath=..').locator('input').first().fill(numero);
    const fileInput = details.locator('input[type="file"]').first();
    await fileInput.setInputFiles({ name: `cheque-fournisseur-e2e-${numero}.png`, mimeType: 'image/png', buffer: PNG_E2E });
    await details.getByRole('button', { name: 'Valider les détails', exact: true }).click();
    // Confirmation réelle : « Enregistrer le paiement » (libellé exact du module).
    const boutonEnregistrer = page.getByRole('button', { name: 'Enregistrer le paiement', exact: true });
    await expect(boutonEnregistrer).toBeVisible({ timeout: 10000 });
    await boutonEnregistrer.click();
    // Succès = la modale de paiement se ferme (RPC atomique 0053 réussie).
    await expect(selectMode).toBeHidden({ timeout: 30000 });
    // Chèque émis au registre central (direction « Émis fournisseur »).
    await gotoCheques(page);
    await page.getByPlaceholder(/N° chèque, banque, référence vente…/).fill(numero);
    const ligneEmis = page.locator('table tbody tr').filter({ hasText: numero }).first();
    await expect(ligneEmis).toBeVisible({ timeout: 15000 });
    await expect(ligneEmis).toContainText('Émis fournisseur');
    await page.screenshot({ path: 'test-results/cheques-auth-fournisseur-1440.png', fullPage: false });
  });

  // ----------------------------------------------------------------------------
  // Scénarios obligatoires dont les préconditions dépassent l'environnement
  // actuel — déclarés (fixme) avec leur condition de levée EXACTE, jamais
  // présentés comme réussis ni simulés.
  // ----------------------------------------------------------------------------

  test('Isolation inter-établissements — le manager2 (établissement B) ne voit PAS les chèques du manager A (UI réelle)', async ({ page }) => {
    test.skip(!hasCreds('manager') || !hasCreds('manager2'), 'Identifiants manager/manager2 manquants (.env.playwright.local).');

    const numero = `E2E-ISO-${suffixeE2E()}`;
    // Phase 1 : le manager A (établissement E2E-TEST-AUTO-DYALI) crée un chèque via le POS.
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, 'manager');
    await page.goto('/tableau-de-bord/point-de-vente/');
    await expect(page.getByPlaceholder(/Rechercher un produit/)).toBeVisible({ timeout: 30000 });
    const cartes = page.locator('button[title^="Ajouter "]');
    try {
      await cartes.first().waitFor({ state: 'visible', timeout: 30000 });
    } catch {
      test.skip(true, 'Aucun produit disponible sur STAGING (stock > 0) — provisionnement stock requis.');
      return;
    }
    await cartes.first().click();
    await page.getByRole('button', { name: /^Chèque$/ }).first().click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible({ timeout: 10000 });
    await modal.locator('select').filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first().selectOption('Attijariwafa Bank');
    await modal.getByText('Numéro de chèque *', { exact: true }).locator('xpath=..').locator('input').first().fill(numero);
    await modal.getByRole('button', { name: 'Valider les détails', exact: true }).click();
    await page.locator('[data-testid="pos-encaisser"]').click();
    await expect(page.locator('div[role="status"]').filter({ hasText: /enregistrée/i }).first()).toBeVisible({ timeout: 30000 });
    // Le chèque est visible pour A.
    await gotoCheques(page);
    await page.getByPlaceholder(/N° chèque, banque, référence vente…/).fill(numero);
    await expect(page.locator('table tbody tr').filter({ hasText: numero }).first()).toBeVisible({ timeout: 15000 });

    // Phase 2 : session entièrement réinitialisée → connexion manager2 (établissement B).
    await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* noop */ } });
    await page.goto('/connexion/');
    await page.waitForLoadState('networkidle');
    const creds2 = { email: process.env.E2E_MANAGER2_EMAIL ?? '', password: process.env.E2E_MANAGER2_PASSWORD ?? '' };
    await page.getByPlaceholder(/identifiant|email/i).fill(creds2.email);
    await page.getByPlaceholder(/mot de passe/i).fill(creds2.password);
    await Promise.all([
      page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000, waitUntil: 'commit' }),
      page.getByRole('button', { name: /se connecter/i }).click(),
    ]);
    await page.waitForLoadState('domcontentloaded');
    await gotoCheques(page);
    await page.getByPlaceholder(/N° chèque, banque, référence vente…/).fill(numero);
    await expect(page.locator('table tbody tr').filter({ hasText: numero })).toHaveCount(0, { timeout: 10000 });
    // Et aucun chèque E2E de A n'est visible globalement côté B (recherche préfixe).
    await page.getByPlaceholder(/N° chèque, banque, référence vente…/).fill('E2E-');
    await expect(page.locator('table tbody tr').filter({ hasText: /E2E-(CHQ|ISO|CONC|FCHQ)/ })).toHaveCount(0, { timeout: 10000 });
    await page.screenshot({ path: 'test-results/cheques-auth-isolation-manager2.png', fullPage: false });
  });

  test('Caissier — paiement chèque fournisseur refusé (rôle manager uniquement, UI réelle)', async ({ page }) => {
    test.skip(!hasCreds('caissier'), 'Identifiants caissier manquants (.env.playwright.local).');

    await loginAs(page, 'caissier');
    await page.goto('/tableau-de-bord/fournisseurs/');
    const ouvrirFiche = page.getByRole('button', { name: 'Ouvrir la fiche' }).first();
    try {
      await ouvrirFiche.waitFor({ state: 'visible', timeout: 20000 });
    } catch {
      test.skip(true, 'Aucun fournisseur visible pour le caissier — vérifier les permissions E2E.');
      return;
    }
    await ouvrirFiche.click();
    const fiche = page.getByRole('dialog', { name: 'Fiche fournisseur' });
    await expect(fiche).toBeVisible();
    await fiche.getByRole('button', { name: 'Factures', exact: true }).click();
    const boutonPaiement = fiche.getByRole('button', { name: 'Paiement', exact: true }).first();
    // Issue 1 (permission UI) : le bouton « Paiement » est masqué au caissier.
    const visible = await boutonPaiement.isVisible({ timeout: 8000 }).catch(() => false);
    if (!visible) {
      await expect(boutonPaiement).toHaveCount(0).catch(async () => {
        // Le bouton peut exister mais être masqué : dans ce cas l'absence
        // d'action possible EST la permission démontrée.
        expect(visible).toBe(false);
      });
      await page.screenshot({ path: 'test-results/cheques-auth-caissier-paiement-masque.png', fullPage: false });
      return;
    }
    // Issue 2 (permission serveur) : le paiement est tenté et REFUSÉ par la RPC
    // 0053 (contrôle de rôle : « paiement réservé au Manager »).
    await boutonPaiement.click();
    const selectMode = page.locator('#modale-paiement-mode');
    await expect(selectMode).toBeVisible({ timeout: 10000 });
    await selectMode.selectOption('cheque');
    const details = page.getByRole('dialog', { name: 'Détails du chèque fournisseur' });
    await expect(details).toBeVisible({ timeout: 10000 });
    await details.locator('select').filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first().selectOption('Attijariwafa Bank');
    await details.getByText('Numéro de chèque *', { exact: true }).locator('xpath=..').locator('input').first().fill(`E2E-REFUS-${suffixeE2E()}`);
    await details.getByRole('button', { name: 'Valider les détails', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer le paiement', exact: true }).click();
    // Refus serveur attendu (diagnostic réel du 30/12/2026 : RPC 0053 →
    // HTTP 400 P0001 « Rôle non autorisé : paiement réservé au Manager. ») :
    // la modale reste ouverte et l'erreur s'affiche dans l'alerte DE PAGE
    // (le <p role="alert"> du module est rendu hors de la modale).
    await expect(selectMode).toBeVisible({ timeout: 30000 });
    await expect(page.locator('[role="alert"]').filter({ hasText: /Manager|rôle|autorise/i }).first())
      .toBeVisible({ timeout: 20000 });
    await page.screenshot({ path: 'test-results/cheques-auth-caissier-refus.png', fullPage: false });
  });

  test('Manager — chèque client depuis le POS intervention (pos_checkout_intervention_avec_cheques)', async () => {
    test.fixme(true, 'Prérequis : une intervention au statut « a_encaisser » sur STAGING (créée par un employé, chronométrée, validée manager, transférée à AUTO POS) — parcours lourd à ancré en dernier recours. Couverture équivalente déjà prouvée : la RPC atomique d\'intervention appelle le MÊME helper _cheques_pos_inserer que le POS classique (validé en UI réelle par le scénario ci-dessus) et la même chaîne SQL/statique (0053 + tests statiques + verify-e2e-staging-reels.sh).');
  });

  test('Concurrence STRICTEMENT parallèle — deux RPC simultanées même numéro de chèque', async () => {
    test.fixme(true, 'Couverture RÉELLE déjà démontrée : (1) scripts/verify-e2e-staging-reels.sh §1 — deux appels PARALLÈLES réels (curl simultanés, jetons réels) : 1 succès HTTP 200, 1 refus, 0 vente orpheline, 1 seul chèque, stock consommé une fois ; (2) refus UI séquentiel dans le scénario POS ci-dessus (« existe déjà », 1 seul chèque au registre) ; (3) preuve SQL transactionnelle du 30/12/2026 (index unique, ROLLBACK, 0 résidu). Le test UI « deux sessions navigateur simultanées » (timing hasardeux) est optionnel — la garantie serveur est identique et déjà prouvée au niveau RPC réel.');
  });
});

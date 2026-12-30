import { test, expect } from '@playwright/test';
import { loginAs, gotoCheques, expectNoHorizontalOverflow } from './fixtures/cheques-auth';

function hasCreds(role: 'manager' | 'caissier') {
  const email = process.env[role === 'manager' ? 'E2E_MANAGER_EMAIL' : 'E2E_CAISSIER_EMAIL'];
  const password = process.env[role === 'manager' ? 'E2E_MANAGER_PASSWORD' : 'E2E_CAISSIER_PASSWORD'];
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

      // Ouvre la première fiche si présente
      const firstRow = page.locator('table tbody tr').first();
      if (await firstRow.count()) {
        await firstRow.click();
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
        await firstRow.click();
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
    await page.goto('/tableau-de-bord/point-de-vente/');
    await expect(page.getByPlaceholder(/Rechercher un produit/)).toBeVisible({ timeout: 30000 });

    // Précondition honnête : un produit disponible (stock > 0, titre « Ajouter … »).
    const cartes = page.locator('button[title^="Ajouter "]');
    test.skip((await cartes.count()) === 0, 'Aucun produit disponible sur STAGING (stock > 0) — provisionnement stock requis.');
    // Le scénario doublon exige un stock >= 2 sur le premier produit disponible.
    const texteCarte = (await cartes.first().textContent()) ?? '';
    const qty = texteCarte.match(/Qté\s+(\d+)/);
    test.skip(!qty || Number(qty[1]) < 2, 'Stock < 2 sur le premier produit disponible — scénario anti-doublon impossible sans provisionnement.');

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
    // (nettoyage opérateur documenté dans docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md §Révocation).
  });

  test('Manager — paiement facture fournisseur par chèque (RPC atomique 0053) + chèque émis au registre', async ({ page }) => {
    test.skip(!hasCreds('manager'), 'Identifiants manager manquants (.env.playwright.local).');
    test.skip(process.env.E2E_SKIP_FOURNISSEUR === '1', 'Scénario fournisseur désactivé explicitement (E2E_SKIP_FOURNISSEUR=1).');

    const numero = `E2E-FCHQ-${suffixeE2E()}`;
    await loginAs(page, 'manager');
    await page.goto('/tableau-de-bord/fournisseurs/');
    const ouvrirFiche = page.getByRole('button', { name: 'Ouvrir la fiche' }).first();
    test.skip(!(await ouvrirFiche.isVisible({ timeout: 20000 }).catch(() => false)), 'Aucun fournisseur sur STAGING — provisionnement requis.');
    await ouvrirFiche.click();
    const fiche = page.getByRole('dialog', { name: 'Fiche fournisseur' });
    await expect(fiche).toBeVisible();
    const ongletFactures = fiche.getByRole('button', { name: 'Factures', exact: true });
    if (!(await ongletFactures.count())) {
      test.skip(true, 'Onglet Factures introuvable — vérifier le rôle/la fiche.');
      return;
    }
    await ongletFactures.click();
    const boutonPayer = fiche.getByRole('button', { name: /Payer/i }).first();
    if (!(await boutonPayer.isVisible({ timeout: 5000 }).catch(() => false))) {
      test.skip(true, 'Aucune facture avec solde dû sur STAGING — créer une facture de test ou provisionner.');
      return;
    }
    await boutonPayer.click();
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
    // Validation du paiement (libellé du bouton de la modale paiement) puis contrôle registre.
    const validerPaiement = page.getByRole('button', { name: /Payer|Valider le paiement|Confirmer/i }).last();
    await validerPaiement.click();
    await expect(page.locator('div[role="status"], div[role="alert"]').first()).toBeVisible({ timeout: 30000 });
    await gotoCheques(page);
    await page.getByPlaceholder(/N° chèque, banque, référence vente…/).fill(numero);
    await expect(page.locator('table tbody tr').filter({ hasText: numero }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('table tbody tr').filter({ hasText: 'Émis fournisseur' }).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/cheques-auth-fournisseur-1440.png', fullPage: false });
  });

  // ----------------------------------------------------------------------------
  // Scénarios obligatoires dont les préconditions dépassent l'environnement
  // actuel — déclarés (fixme) avec leur condition de levée EXACTE, jamais
  // présentés comme réussis ni simulés.
  // ----------------------------------------------------------------------------

  test('Manager — chèque client depuis le POS intervention (pos_checkout_intervention_avec_cheques)', async () => {
    test.fixme(true, 'Prérequis : une intervention au statut « a_encaisser » sur STAGING + parcours caissier à ancrer avec de vrais identifiants. RPC atomique déjà livrée et testée au niveau SQL/statique (0053 + tests statiques).');
  });

  test('Isolation inter-établissements — un second établissement ne voit pas les chèques E2E', async () => {
    test.fixme(true, 'Prérequis : provisioning du second compte/établissement (E2E_MANAGER2_EMAIL/PASSWORD + second establishment_id) demandé dans docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md §3. RLS tenant_isolation vérifiée en lecture sur STAGING (policy existante + current_establishment_id).');
  });

  test('Caissier — refus serveur du paiement chèque fournisseur (rôle manager uniquement)', async () => {
    test.fixme(true, 'Prérequis : identifiants caissier + facture avec solde. Le contrôle de rôle est serveur (registrer_paiement_facture_avec_cheque : role not in (manager, saas_admin) → exception) — testé au niveau SQL ; le test UI réel sera ancré dès provisionnement.');
  });

  test('Concurrence STRICTEMENT parallèle — deux RPC simultanées même numéro de chèque', async () => {
    test.fixme(true, 'Couverture existante : (1) test séquentiel anti-doublon ci-dessus (UI réelle) ; (2) preuve SQL transactionnelle STAGING du 30/12/2026 (index unique cheques_emis_fournisseur_number_unique — insertion dupliquée refusée, ROLLBACK, 0 résidu : supabase/verification/auto-d/202612301341*_test_concurrence_*.txt). Le test parallèle UI (deux sessions simultanées) exige un établissement de test avec stock contrôlé — demandé au provisioning.');
  });
});

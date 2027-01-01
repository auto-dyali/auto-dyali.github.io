import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';

/**
 * E2E — Super Admin › Entreprises › Actions › Réinitialiser le compte
 *
 * SÉCURITÉ / CONTRAINTES :
 * - Aucun secret affiché (pas de log cookies/tokens/mots de passe).
 * - Authentification UNIQUEMENT via storageState Playwright autorisé.
 * - Ne crée pas de session Super Admin artificielle, ne contourne pas l'auth.
 * - Cibles = établissements JETABLES uniquement (noms explicitement fournis).
 * - Staging uniquement (ref attendu: yocufscgninxiihwiepa) — jamais Production.
 *
 * Variables d'environnement :
 *   RESET_E2E_STORAGE_STATE   chemin vers storageState.json (Super Admin Staging autorisé)
 *   RESET_E2E_BASE_URL        URL app Staging (ex: https://... ou http://localhost:3000)
 *   RESET_E2E_ESTABLISHMENT_A nom EXACT de l'établissement jetable A (cible reset)
 *   RESET_E2E_ESTABLISHMENT_B nom EXACT de l'établissement voisin jetable B (doit rester inchangé)
 *
 * Exécution :
 *   RESET_E2E_BASE_URL=... RESET_E2E_STORAGE_STATE=... \
 *   RESET_E2E_ESTABLISHMENT_A='ZZ_RESET_E2E_A' RESET_E2E_ESTABLISHMENT_B='ZZ_RESET_E2E_B' \
 *   npx playwright test scripts/e2e/reset-compte-pro.spec.ts --project=chromium
 */

const STORAGE_STATE = process.env.RESET_E2E_STORAGE_STATE || '';
const BASE_URL = process.env.RESET_E2E_BASE_URL || process.env.PLAYWRIGHT_BASE_URL || '';
const NAME_A = process.env.RESET_E2E_ESTABLISHMENT_A || '';
const NAME_B = process.env.RESET_E2E_ESTABLISHMENT_B || '';

function hasAuth(): boolean {
  return Boolean(STORAGE_STATE) && fs.existsSync(STORAGE_STATE);
}
function hasTargets(): boolean {
  return Boolean(NAME_A) && Boolean(NAME_B) && NAME_A !== NAME_B;
}
function isJetableName(name: string): boolean {
  // Garde-fou côté test : refuse les noms qui ne ressemblent pas à un établissement de test jetable.
  return /^ZZ_/.test(name) || /TEST|E2E|JETABLE/i.test(name);
}

const READY = hasAuth() && hasTargets() && isJetableName(NAME_A) && isJetableName(NAME_B);

test.describe('Reset compte pro — E2E (Staging)', () => {
  test.skip(!READY, 'BLOQUÉ: fournir RESET_E2E_STORAGE_STATE + RESET_E2E_ESTABLISHMENT_A/B (jetables).');

  test.use({ storageState: STORAGE_STATE || undefined, baseURL: BASE_URL || undefined });

  test.beforeEach(async ({}, testInfo) => {
    // Garde-fou identité staging (URL). Ne loggue pas de secrets.
    const base = String(testInfo.project.use.baseURL || BASE_URL || '');
    if (!base) test.skip(true, 'BLOQUÉ: RESET_E2E_BASE_URL/PLAYWRIGHT_BASE_URL manquant.');
    if (/nxmsqqoflskfajqrqddw/.test(base)) {
      throw new Error('REFUS: URL de Production détectée — test interdit.');
    }
  });

  async function gotoEntreprises(page: Page) {
    await page.goto('/super-admin/entreprises/');
    await expect(page.getByRole('heading', { name: /Abonn/i }).first()).toBeVisible({ timeout: 30000 });
  }

  async function openActionsFor(page: Page, name: string) {
    // Le bouton Actions porte aria-label "Actions pour <nom>"
    const trigger = page.getByRole('button', { name: new RegExp(`Actions pour ${escapeRe(name)}`, 'i') }).first();
    await expect(trigger).toBeVisible({ timeout: 15000 });
    await trigger.click();
    const menu = page.getByRole('menu', { name: new RegExp(`Actions pour ${escapeRe(name)}`, 'i') });
    await expect(menu).toBeVisible();
    return menu;
  }

  async function readCompteur(page: Page, label: string): Promise<string> {
    const row = page.getByText(label, { exact: false }).first();
    await expect(row).toBeVisible();
    return (await row.innerText()).trim();
  }

  function escapeRe(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  test('S1 affichage action + S2 aperçu et refus', async ({ page }) => {
    await gotoEntreprises(page);
    const menu = await openActionsFor(page, NAME_A);
    const resetItem = menu.getByRole('menuitem', { name: new RegExp(`Réinitialiser le compte de ${escapeRe(NAME_A)}`, 'i') });
    await expect(resetItem).toBeVisible();
    await resetItem.click();

    // Modal ouverte
    const dialog = page.getByRole('dialog', { name: new RegExp(`Réinitialiser le compte de ${escapeRe(NAME_A)}`, 'i') });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(NAME_A).first()).toBeVisible();
    // aperçu serveur (compteurs/montants/libellés)
    await expect(dialog.getByText(/Aperçu \(état actuel\)/i)).toBeVisible({ timeout: 20000 });
    await expect(dialog.getByText(/Ventes|Mouvements stock|Documents commerciaux|Chèques/i).first()).toBeVisible();
    await expect(dialog.getByText(/Compteurs remis à zéro/i)).toBeVisible();

    // Refus nom incorrect
    const input = dialog.getByLabel(/Saisissez le nom exact/i);
    await input.fill('NOM-INCORRECT');
    const confirmBtn = dialog.getByRole('button', { name: /Confirmer la réinitialisation/i });
    await expect(confirmBtn).toBeDisabled();

    // Refus confirmation incomplète (nom correct mais case non cochée)
    await input.fill(NAME_A);
    const checkbox = dialog.getByRole('checkbox');
    await expect(checkbox).not.toBeChecked();
    await expect(confirmBtn).toBeDisabled();

    // cocher puis décocher = refus
    await checkbox.check();
    await expect(confirmBtn).toBeEnabled();
    await checkbox.uncheck();
    await expect(confirmBtn).toBeDisabled();
  });

  test('S3 modes visibles (5) + S4 exécution contrôlée + voisin B inchangé', async ({ page }) => {
    test.slow();
    await gotoEntreprises(page);

    // Voisin B visible avant action
    await expect(page.getByText(NAME_B).first()).toBeVisible({ timeout: 20000 });

    const menu = await openActionsFor(page, NAME_A);
    await menu.getByRole('menuitem', { name: new RegExp(`Réinitialiser le compte de ${escapeRe(NAME_A)}`, 'i') }).click();
    const dialog = page.getByRole('dialog', { name: new RegExp(`Réinitialiser le compte de ${escapeRe(NAME_A)}`, 'i') });
    await expect(dialog).toBeVisible();

    // Les 5 modes doivent être visibles
    for (const label of [
      'Uniquement les ventes',
      'Uniquement les stocks',
      'Uniquement les documents commerciaux',
      'Uniquement les chèques et historiques',
      'Compte opérationnel complet',
    ]) {
      await expect(dialog.getByText(label, { exact: false }).first()).toBeVisible();
    }

    // Exécution RÉELLE uniquement si explicitement autorisée (données jetables confirmées)
    const allowReal = process.env.RESET_E2E_ALLOW_REAL_RESET === '1';
    test.skip(!allowReal, 'Exécution réelle non autorisée (définir RESET_E2E_ALLOW_REAL_RESET=1 après confirmation jetable).');

    // Mode par défaut (ventes) — exécution contrôlée
    await dialog.getByLabel(/Saisissez le nom exact/i).fill(NAME_A);
    await dialog.getByRole('checkbox').check();
    const confirmBtn = dialog.getByRole('button', { name: /Confirmer la réinitialisation/i });
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Rapport avant/après
    await expect(dialog.getByText(/Réinitialisation terminée/i)).toBeVisible({ timeout: 60000 });
    await expect(dialog.getByText(/Rapport avant \/ après/i)).toBeVisible();
    await expect(dialog.getByText(/Aucune donnée modifiée hors de l.?établissement ciblé/i)).toBeVisible();
    await dialog.getByRole('button', { name: /Fermer/i }).click();

    // Voisin B toujours présent
    await expect(page.getByText(NAME_B).first()).toBeVisible();
  });

  test('S5 responsive 390/768/1280', async ({ browser }) => {
    for (const vp of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }]) {
      const context = await browser.newContext({ storageState: STORAGE_STATE, viewport: vp, baseURL: BASE_URL || undefined });
      const page = await context.newPage();
      await gotoEntreprises(page);
      const menu = await openActionsFor(page, NAME_A);
      await menu.getByRole('menuitem', { name: new RegExp(`Réinitialiser le compte de ${escapeRe(NAME_A)}`, 'i') }).click();
      const dialog = page.getByRole('dialog', { name: new RegExp(`Réinitialiser le compte de ${escapeRe(NAME_A)}`, 'i') });
      await expect(dialog).toBeVisible();
      // pas d'overflow horizontal bloquant majeur
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(40);
      await context.close();
    }
  });
});

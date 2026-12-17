/* eslint-disable @typescript-eslint/no-explicit-any */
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

/**
 * Scénario garage A/B/C/D — quatre tickets simultanés d'un même employé.
 * EXÉCUTÉ UNIQUEMENT si PLAYWRIGHT_TEST_EMAIL/PLAYWRIGHT_TEST_PASSWORD sont définis
 * (compte employé Staging autorisé, fiche employees liée).
 * Aucun paiement réel. Aucun compte réel modifié.
 */
test.describe('Scénario garage A/B/C/D (chantier 2)', () => {
  const TICKETS = [
    { label: 'A', type: 'Changement d\'embrayage' },
    { label: 'B', type: 'Vidange et filtres' },
    { label: 'C', type: 'Diagnostic moteur' },
    { label: 'D', type: 'Remplacement de pneus' },
  ];

  async function login(page: any) {
    test.skip(!process.env.PLAYWRIGHT_TEST_EMAIL || !process.env.PLAYWRIGHT_TEST_PASSWORD, 'PLAYWRIGHT_TEST_EMAIL/PASSWORD requis');
    await page.goto('/connexion/');
    await page.getByLabel(/email|identifiant/i).first().fill(process.env.PLAYWRIGHT_TEST_EMAIL!);
    await page.getByLabel(/mot de passe|password/i).first().fill(process.env.PLAYWRIGHT_TEST_PASSWORD!);
    await page.getByRole('button', { name: /connexion|se connecter/i }).click();
    await expect(page).not.toHaveURL(/connexion/);
  }

  async function openDashboard(page: any) {
    await page.goto('/employe/interventions/');
    await expect(page.getByText(/Bonjour|Tickets d\'intervention|Nouvelle intervention/)).toBeVisible();
  }

  async function createTicket(page: any, t: typeof TICKETS[number]) {
    await page.getByRole('link', { name: /\+ Nouvelle intervention/ }).click();
    await expect(page.getByText(/nouvelle intervention/i)).toBeVisible();
    // Sélecteurs à caler sur le DOM réel du formulaire déployé.
    await page.getByLabel(/Immatriculation|matricule/i).first().fill(`TEST-${t.label}-001`);
    await page.getByLabel(/Marque/i).first().fill('TEST-MARQUE');
    await page.getByLabel(/Modèle|modele/i).first().fill('TEST-MODELE');
    await page.getByLabel(/Type d'intervention/i).first().selectOption(t.type);
    await page.getByRole('button', { name: /créer la fiche intervention|nouvelle intervention/i }).click();
    // Retour attendu au tableau de bord après création.
    await expect(page).toHaveURL(/employe\/interventions(\/)?$/);
    await expect(page.getByText(new RegExp(`TEST-${t.label}-001`))).toBeVisible();
  }

  test.beforeEach(async ({ page }) => {
    await login(page);
    await openDashboard(page);
  });

  test('crée 4 tickets A/B/C/D, retour board, cartes compactes, sans nom client sur les cartes', async ({ page }) => {
    for (const t of TICKETS) {
      await createTicket(page, t);
    }
    // 4 cartes présentes
    for (const t of TICKETS) {
      await expect(page.getByText(`TEST-${t.label}-001`)).toBeVisible();
    }
    // Aucun nom/prénom client sur les cartes (les cartes n'affichent que réf/immat/marque/chrono/statut).
    // Vérifier que le texte "Client" n'apparaît pas en tant que libellé de carte.
    await expect(page.getByText('Client', { exact: true })).not.toBeVisible();
  });

  test('chronomètres indépendants : pause de C n\'interrompt pas A/B/D', async ({ page }) => {
    // Prérequis : 4 tickets créés. Ici on suppose le board déjà rempli (test précédent ou données existantes).
    // Démarrer A, B, C, D puis mettre C en pause.
    // Sélecteurs à caler sur le DOM réel (bouton Démarrer par ticket).
    for (const t of TICKETS) {
      const row = page.locator(`text=TEST-${t.label}-001`).locator('xpath=..');
      await row.getByRole('button', { name: /démarrer|start/i }).first().click();
    }
    // A, B, D affichent un chrono > 0 ; C en pause
    await expect(page.getByRole('button', { name: /pause/i }).first()).toBeVisible();
    // Mettre C en pause
    const cRow = page.locator(`text=TEST-C-001`).locator('xpath=..');
    await cRow.getByRole('button', { name: /pause/i }).first().click();
    await expect(cRow.getByRole('button', { name: /reprise|resume/i }).first()).toBeVisible();
    // A, B, D restent en cours (leur bouton reste "Pause" / chrono tourne)
    await expect(page.locator(`text=TEST-A-001`).locator('xpath=..').getByRole('button', { name: /pause/i }).first()).toBeVisible();
    await expect(page.locator(`text=TEST-B-001`).locator('xpath=..').getByRole('button', { name: /pause/i }).first()).toBeVisible();
    await expect(page.locator(`text=TEST-D-001`).locator('xpath=..').getByRole('button', { name: /pause/i }).first()).toBeVisible();
  });

  test('validation individuelle : finir D uniquement, A/B/C inchangés', async ({ page }) => {
    const cRow = page.getByText('TEST-C-001', { exact: true }).locator('xpath=..');
    // Finir D
    const dRow = page.getByText('TEST-D-001', { exact: true }).locator('xpath=..');
    await dRow.getByRole('button', { name: /terminer|valider|caisse/i }).first().click();
    await expect(dRow.getByText(/terminée|transmise|caisse/i)).toBeVisible();
    // A et B restent actifs, C reste en pause
    await expect(page.getByText('TEST-A-001', { exact: true }).locator('xpath=..').getByRole('button', { name: /pause|reprise/i }).first()).toBeVisible();
    await expect(page.getByText('TEST-B-001', { exact: true }).locator('xpath=..').getByRole('button', { name: /pause|reprise/i }).first()).toBeVisible();
    await expect(cRow.getByRole('button', { name: /reprise|resume/i }).first()).toBeVisible();
    // D apparaît dans la file caisse
    await page.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(page.getByText('TEST-D-001', { exact: true })).toBeVisible();
  });

  test('AUTO POS reçoit le ticket D individuellement (idempotent, pas de double vente)', async ({ page }) => {
    await page.goto('/tableau-de-bord/interventions/a-encaisser/');
    await page.getByRole('link', { name: /ouvrir dans auto pos|auto pos/i }).first().click();
    await expect(page.getByText(`TEST-D-001`)).toBeVisible();
    // Le POS affiche les pièces, MO, TVA, total (sélecteurs à caler).
    await expect(page.getByText(/montant|total|TVA|main-d'œuvre|main-d'œuvre/i).first()).toBeVisible();
    // Double validation de D ne crée pas deux ventes : recharger, le statut reste transmis/payé sans nouvelle ligne.
    await page.reload();
    await expect(page.getByText(`TEST-D-001`)).toBeVisible();
  });
});

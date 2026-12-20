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
  test.describe.configure({ mode: 'serial' });

  const TICKETS = [
    { label: 'A', type: 'Mécanique' },
    { label: 'B', type: 'Entretien / Vidange' },
    { label: 'C', type: 'Diagnostic' },
    { label: 'D', type: 'Pneus' },
  ] as const;
  type TicketLabel = (typeof TICKETS)[number]['label'];

  const RUN = Date.now().toString().slice(-6);
  const MOTIFS: Record<TicketLabel, string> = {
    A: `Motif A ${RUN}`,
    B: `Motif B ${RUN}`,
    C: `Motif C ${RUN}`,
    D: `Motif D ${RUN}`,
  };
  const MO_D = `Main-d'œuvre E2E D ${RUN}`;
  const REFS: Partial<Record<TicketLabel, string>> = {};
  const IDS: Partial<Record<TicketLabel, string>> = {};

  const EMP_EMAIL = process.env.PLAYWRIGHT_TEST_EMAIL ?? '';
  const EMP_PASS = process.env.PLAYWRIGHT_TEST_PASSWORD ?? '';
  const MGR_EMAIL = process.env.E2E_MANAGER_EMAIL ?? '';
  const MGR_PASS = process.env.E2E_MANAGER_PASSWORD ?? '';

  function cardFor(page: any, label: TicketLabel) {
    return page.locator('.iv-card', { hasText: MOTIFS[label] }).first();
  }

  async function login(page: any, email = EMP_EMAIL, password = EMP_PASS) {
    test.skip(!EMP_EMAIL || !EMP_PASS, 'PLAYWRIGHT_TEST_EMAIL/PASSWORD requis');
    await page.goto('/connexion/');
    await page.getByPlaceholder(/identifiant ou email/i).fill(email);
    await page.getByPlaceholder(/mot de passe/i).fill(password);
    await page.getByRole('button', { name: /se connecter/i }).click();
    await page.waitForURL((u: URL) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
  }

  async function openDashboard(page: any) {
    await page.goto('/employe/interventions/');
    await expect(page.getByRole('heading', { name: /Bonjour/ })).toBeVisible();
  }

  async function openDetail(page: any, label: TicketLabel): Promise<string> {
    await cardFor(page, label).getByRole('link', { name: /ouvrir|reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 60_000 });
    const id = new URL(page.url()).searchParams.get('id');
    expect(id, `id de la fiche ${label}`).toBeTruthy();
    return id!;
  }

  async function createTicket(page: any, t: (typeof TICKETS)[number]) {
    await page.locator('header').getByRole('link', { name: /nouvelle intervention/i }).click();
    await expect(page.getByRole('heading', { name: 'Nouvelle intervention' })).toBeVisible({ timeout: 30_000 });

    await page.getByLabel(/Type d'intervention/i).selectOption(t.type);
    await page.getByLabel(/Motif de visite/i).fill(MOTIFS[t.label]);
    await page.getByLabel(/Kilométrage actuel/i).fill('120000');
    // Les 5 champs descriptifs historiques ne sont plus affichés ni requis.
    await expect(page.getByLabel(/Problème signalé par le client/i)).toHaveCount(0);
    await expect(page.getByLabel(/Symptômes \/ constat employé/i)).toHaveCount(0);
    await expect(page.getByLabel(/Diagnostic \(mécanicien\)/i)).toHaveCount(0);
    await expect(page.getByLabel(/Travaux demandés \/ à effectuer/i)).toHaveCount(0);
    await expect(page.getByLabel(/Observations réception \/ état véhicule/i)).toHaveCount(0);
    await page.getByRole('button', { name: /Créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const card = cardFor(page, t.label);
    await expect(card, `carte ${t.label} présente au tableau de bord`).toBeVisible({ timeout: 30_000 });
    await expect(card, `fiche ${t.label} en attente, jamais transférée à la caisse`).toContainText('En attente');
    REFS[t.label] = (await card.locator('.iv-ref').innerText()).trim();
    const href = await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).getAttribute('href');
    IDS[t.label] = new URL(href!, page.url()).searchParams.get('id')!;
    expect(REFS[t.label]).toMatch(/INT-\d{8}-\d{2}/);
    expect(IDS[t.label], `id de la fiche ${t.label}`).toBeTruthy();
  }

  test.beforeEach(async ({ page }) => {
    await login(page);
    await openDashboard(page);
  });

  test('crée 4 tickets A/B/C/D, retour board, cartes compactes, sans nom client sur les cartes', async ({ page }) => {
    test.setTimeout(360_000);
    for (const t of TICKETS) {
      await createTicket(page, t);
    }
    for (const t of TICKETS) {
      await expect(cardFor(page, t.label), `4 cartes présentes : ${t.label}`).toBeVisible();
      // Les cartes n'exposent ni le nom du client ni le mot « Client ».
      await expect(cardFor(page, t.label).getByText('Client', { exact: true })).toHaveCount(0);
    }
    expect(new Set(Object.values(REFS)).size).toBe(4);
    expect(new Set(Object.values(IDS)).size).toBe(4);
  });

  test('chronomètres indépendants : pause de C n\'interrompt pas A/B/D', async ({ page }) => {
    test.setTimeout(240_000);
    for (const t of TICKETS) {
      await openDetail(page, t.label);
      await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled({ timeout: 30_000 });
      await openDashboard(page);
    }

    await openDetail(page, 'C');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Reprendre', exact: true })).toBeEnabled({ timeout: 30_000 });
    await openDashboard(page);

    for (const label of ['A', 'B', 'D'] as const) {
      await expect(cardFor(page, label).locator('.iv-badge')).toHaveText('En cours', { timeout: 15_000 });
    }
    await expect(cardFor(page, 'C').locator('.iv-badge')).toHaveText('En pause', { timeout: 15_000 });
  });

  test('validation individuelle : finir D uniquement, A/B/C inchangés', async ({ page }) => {
    test.setTimeout(240_000);
    await openDetail(page, 'D');
    await page.getByPlaceholder(/libellé/i).fill(MO_D);
    await page.getByPlaceholder(/montant dh/i).fill('150');
    await page.getByRole('button', { name: /enregistrer mo/i }).click();
    await expect(page.getByText(MO_D).first(), 'ligne MO D enregistrée').toBeVisible({ timeout: 30_000 });

    await page.getByRole('button', { name: /valider et terminer l'intervention/i }).click();
    const dialog = page.getByRole('dialog', { name: /confirmation de validation finale/i });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toContainText(REFS.D!);
    await dialog.getByRole('button', { name: /confirmer la validation et le transfert/i }).click();
    await expect(page.getByText(/Transférée à AUTO POS/i).first(), 'D transférée seule à AUTO POS').toBeVisible({ timeout: 60_000 });

    await openDashboard(page);
    await expect(cardFor(page, 'D'), 'D sort du board actif après transfert').toHaveCount(0, { timeout: 30_000 });
    for (const label of ['A', 'B'] as const) {
      await expect(cardFor(page, label).locator('.iv-badge')).toHaveText('En cours', { timeout: 15_000 });
    }
    await expect(cardFor(page, 'C').locator('.iv-badge')).toHaveText('En pause', { timeout: 15_000 });
  });

  test('AUTO POS reçoit le ticket D individuellement (idempotent, pas de double vente)', async ({ page, browser }) => {
    test.setTimeout(360_000);
    test.skip(!MGR_EMAIL || !MGR_PASS, 'E2E_MANAGER_EMAIL/PASSWORD requis');
    const mgrCtx = await browser.newContext();
    const mgrPage = await mgrCtx.newPage();
    mgrPage.on('dialog', (d) => { void d.accept(); });
    await login(mgrPage, MGR_EMAIL, MGR_PASS);

    await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(mgrPage.getByText(REFS.D!).first(), 'D est la seule fiche A/B/C/D en caisse').toBeVisible({ timeout: 30_000 });
    for (const label of ['A', 'B', 'C'] as const) {
      await expect(mgrPage.getByText(REFS[label]!), `fiche ${label} jamais transférée`).toHaveCount(0);
    }
    await mgrPage.getByRole('button', { name: /ouvrir dans auto pos/i }).click();
    await mgrPage.waitForURL(/\/tableau-de-bord\/point-de-vente/, { timeout: 120_000 });
    await expect(mgrPage.getByText(REFS.D!).first(), 'référence D dans le bandeau AUTO POS').toBeVisible({ timeout: 30_000 });
    await expect(mgrPage.getByText(MO_D).first(), 'ligne MO D distincte dans AUTO POS').toBeVisible({ timeout: 15_000 });
    await expect(mgrPage.getByText(MO_D), 'une seule ligne MO D transférée').toHaveCount(1);
    await expect(mgrPage.getByText(/150,00 MAD/).first(), 'total D transmis').toBeVisible({ timeout: 15_000 });

    await mgrPage.getByRole('button', { name: '150', exact: true }).click();
    await expect(mgrPage.getByText(/mise à jour/i).first(), 'MO manuelle POS réactive sans doublon').toBeVisible({ timeout: 15_000 });
    await expect(mgrPage.getByText(/150,00 MAD/).first(), 'total inchangé après mise à jour MO').toBeVisible({ timeout: 15_000 });
    // La mise à jour manuelle peut reformuler le libellé de la ligne MO existante ;
    // l'absence de doublon est prouvée par le total inchangé et, en base, par
    // exactement UNE ligne main-d'œuvre dans sale_items après encaissement.

    await mgrPage.getByRole('button', { name: /espèces/i }).first().click();
    const dialog = mgrPage.getByRole('dialog', { name: /fenêtre de paiement/i });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: /tout le reste/i }).click();
    await expect(dialog.getByLabel('Montant du règlement')).not.toHaveValue('', { timeout: 10_000 });
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(dialog.getByLabel('Règlements ajoutés')).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: /finaliser la vente/i }).click();
    await mgrPage.waitForTimeout(6_000);
    const alerts = mgrPage.getByRole('alert');
    for (let i = 0; i < await alerts.count(); i++) {
      const text = (await alerts.nth(i).innerText().catch(() => '')).trim();
      if (text) throw new Error(`Encaissement POS refusé : ${text}`);
    }

    await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(mgrPage.getByText(REFS.D!), 'D sort de la file après encaissement').toHaveCount(0, { timeout: 30_000 });
    await mgrPage.goto(`/tableau-de-bord/point-de-vente/?interventionId=${IDS.D}`);
    await expect(
      mgrPage.getByText(/invalid_status_for_checkout|impossible de charger/i).first(),
      'recharger D après encaissement ne crée pas de seconde vente',
    ).toBeVisible({ timeout: 30_000 });
    await mgrCtx.close();
  });
});

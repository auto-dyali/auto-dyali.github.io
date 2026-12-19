import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Chantier 2 — Refonte Interventions : cartes premium + tableau de bord KPI
 * animé, sur Staging réel uniquement (yocufscgninxiihwiepa via .env.local).
 *
 * Vérifie :
 *  - les 10 cartes KPI animées sont calculées sur les données réelles et
 *    cliquables (chaque clic ouvre la liste réellement filtrée) ;
 *  - les KPI compacts filtrent réellement les cartes ;
 *  - les actions de carte (Pièces & MO, Modifier, chronomètre) appellent les
 *    RPC existantes sans créer de deuxième système ;
 *  - le responsive ordinateur / tablette / smartphone ne coupe ni cartes,
 *    ni modales, ni boutons ;
 *  - la page de supervision manager s'affiche pour un rôle autorisé.
 *
 * Aucun secret n'est journalisé ; comptes E2E chargés depuis
 * .env.playwright.local (E2E_TEST_*, E2E_CAISSIER_*).
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';
const CAIS_EMAIL = process.env.E2E_CAISSIER_EMAIL ?? '';
const CAIS_PASS = process.env.E2E_CAISSIER_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/interventions-dashboard';
mkdirSync(EVIDENCE, { recursive: true });

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

type KpiSnapshot = Record<string, { value: number; filter: string }>;

async function readKpis(page: Page): Promise<KpiSnapshot> {
  const snapshot: KpiSnapshot = {};
  const cards = page.locator('.ivd-metric');
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    const card = cards.nth(i);
    const key = await card.getAttribute('data-kpi-key');
    const value = Number(await card.getAttribute('data-kpi-value'));
    const filter = (await card.getAttribute('data-kpi-filter')) ?? '';
    if (key) snapshot[key] = { value, filter };
  }
  return snapshot;
}

async function openKpiView(page: Page) {
  await page.getByRole('tab', { name: /Vue KPI anim/i }).click();
  await expect(page.locator('.ivd-root')).toHaveAttribute('data-view', 'kpi');
  await expect(page.locator('.ivd-metric')).toHaveCount(10);
}

test.describe('Interventions — dashboard refondu (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS, 'E2E_TEST_EMAIL/PASSWORD requis (.env.playwright.local)');

  test('KPI réels cliquables, actions cartes et responsive (employé)', async ({ page }) => {
    test.setTimeout(360_000);
    page.on('dialog', (d) => { void d.accept(); });
    const RUN = Date.now().toString().slice(-6);
    const MOTIF = `Dashboard KPI ${RUN}`;
    const MOTIF_EDIT = `${MOTIF} modifié`;
    const MO = `Main-d'œuvre Dashboard ${RUN}`;

    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/');
    await expect(page.getByRole('heading', { name: /Bonjour/ })).toBeVisible({ timeout: 30_000 });

    // ---------- Création d'une fiche réelle (sans client ni véhicule) ----------
    await page.getByRole('link', { name: /nouvelle intervention/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Nouvelle intervention' })).toBeVisible({ timeout: 30_000 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);
    await page.getByLabel(/Kilométrage actuel/i).fill('125000');
    await page.getByRole('button', { name: /Créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card, 'nouvelle fiche visible').toBeVisible({ timeout: 30_000 });
    await expect(card.locator('.iv-badge')).toHaveText('En attente');
    await expect(card).not.toContainText(/Client/);
    await expect(card).toContainText('Titulaire');

    // ---------- Actions carte : Pièces & MO via RPC existantes ----------
    await card.getByRole('button', { name: /pièces & mo/i }).click();
    const quickDialog = page.getByRole('dialog', { name: /Pièces et main-d'œuvre/i });
    await expect(quickDialog).toBeVisible({ timeout: 20_000 });
    const productSelect = quickDialog.getByLabel(/Produit catalogue/i);
    await expect(productSelect).toBeEnabled({ timeout: 30_000 });
    const productId = await productSelect.locator('option').evaluateAll((opts) => {
      const enabled = opts.find((o) => (o as HTMLOptionElement).value && !(o as HTMLOptionElement).disabled);
      return enabled ? (enabled as HTMLOptionElement).value : '';
    });
    expect(productId, 'un produit réel du catalogue STOCK est disponible').toBeTruthy();
    await productSelect.selectOption(productId);
    await quickDialog.getByRole('button', { name: /ajouter pièce/i }).click();
    await expect(quickDialog.locator('.ivd-qitem').first(), 'pièce ajoutée').toBeVisible({ timeout: 30_000 });
    await quickDialog.getByPlaceholder('Libellé').fill(MO);
    await quickDialog.getByLabel(/Montant \(DH\)/i).fill('150');
    await quickDialog.getByRole('button', { name: /enregistrer mo/i }).click();
    await expect(quickDialog.locator('.ivd-qitem.is-mo')).toHaveCount(1, { timeout: 30_000 });
    await expect(quickDialog.locator('.ivd-qitem.is-mo')).toContainText(MO);
    await expect(quickDialog.locator('.ivd-qitem.is-mo')).toContainText('150.00 DH');
    await quickDialog.getByRole('button', { name: 'Fermer' }).click();
    await expect(quickDialog).toHaveCount(0);

    // ---------- Modification de la fiche via RPC existante ----------
    await card.getByRole('button', { name: /modifier/i }).click();
    const editDialog = page.getByRole('dialog', { name: /Modifier INT-/i });
    await expect(editDialog).toBeVisible({ timeout: 20_000 });
    await editDialog.getByLabel(/Description/i).fill(MOTIF_EDIT);
    await editDialog.getByRole('button', { name: /^Enregistrer$/ }).click();
    await expect(editDialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card, 'description mise à jour affichée').toContainText(MOTIF_EDIT, { timeout: 30_000 });
    await expect(card.locator('.ivd-fin')).toContainText('150.00 DH');

    // ---------- Chronomètre depuis la carte ----------
    await card.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await expect(card.locator('.iv-badge')).toHaveText('En cours', { timeout: 30_000 });
    await card.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(card.locator('.iv-badge')).toHaveText('En pause', { timeout: 30_000 });
    await card.getByRole('button', { name: 'Reprendre', exact: true }).click();
    await expect(card.locator('.iv-badge')).toHaveText('En cours', { timeout: 30_000 });

    // ---------- KPI compacts : filtrage réel ----------
    const compactFilter = page.getByRole('button', { name: 'Filtrer : En cours' });
    await compactFilter.click();
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'en_cours');
    await expect(page.locator('.iv-card[data-status="en_cours"]')).toHaveCount(
      await page.locator('.iv-card[data-status="en_cours"]').count(),
    );
    await expect(page.locator('.iv-card')).not.toHaveCount(0);
    for (const s of await page.locator('.iv-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))) {
      expect(s, 'filtre compact « En cours » réel').toBe('en_cours');
    }
    await compactFilter.click();
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'actives');

    // ---------- Répartition réelle via le filtre « Toutes » ----------
    await openKpiView(page);
    const snapshot = await readKpis(page);
    expect(Object.keys(snapshot).sort()).toEqual(
      ['a_encaisser', 'brouillon', 'en_cours', 'en_pause', 'montant', 'payee', 'productivite', 'temps_moyen', 'terminee', 'total'].sort(),
    );

    await page.locator('.ivd-metric[data-kpi-key="total"]').click();
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-view', 'ops');
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'all');
    const allCards = page.locator('.iv-card');
    const totalCount = await allCards.count();
    expect(snapshot.total.value, 'KPI Total = nombre réel de fiches visibles').toBe(totalCount);
    await expect(page.locator('.ivd-filter-banner')).toContainText(`${totalCount} intervention(s)`);
    const allData = await allCards.evaluateAll((els) =>
      els.map((e) => ({
        status: e.getAttribute('data-status') ?? '',
        total: Number(e.getAttribute('data-grand-total') ?? 0),
        meta: e.querySelector('.ivd-card-meta')?.textContent ?? '',
      })),
    );
    const statusCounts: Record<string, number> = {};
    for (const d of allData) statusCounts[d.status] = (statusCounts[d.status] ?? 0) + 1;
    const nonCancelled = totalCount - (statusCounts.annulee ?? 0) - (statusCounts.refusee ?? 0);
    const finalized =
      (statusCounts.terminee ?? 0) + (statusCounts.a_encaisser ?? 0) + (statusCounts.payee ?? 0);
    const timedExpected = allData.filter((d) => {
      if (d.status === 'en_cours') return true;
      const m = d.meta.match(/(\d{2}):(\d{2}):(\d{2})/);
      return !!m && Number(m[1]) + Number(m[2]) + Number(m[3]) > 0;
    }).length;
    expect(snapshot.brouillon.value).toBe(statusCounts.brouillon ?? 0);
    expect(snapshot.en_cours.value).toBe(statusCounts.en_cours ?? 0);
    expect(snapshot.en_pause.value).toBe(statusCounts.en_pause ?? 0);
    expect(snapshot.terminee.value).toBe(statusCounts.terminee ?? 0);
    expect(snapshot.a_encaisser.value).toBe(statusCounts.a_encaisser ?? 0);
    expect(snapshot.payee.value).toBe(statusCounts.payee ?? 0);
    expect(snapshot.productivite.value).toBe(
      nonCancelled > 0 ? Math.round((finalized / nonCancelled) * 100) : 0,
    );
    const sumNonCancelled = allData
      .filter((d) => !['annulee', 'refusee'].includes(d.status))
      .reduce((sum, d) => sum + d.total, 0);
    expect(snapshot.montant.value).toBeCloseTo(sumNonCancelled, 1);

    // ---------- Chaque carte KPI ouvre sa liste réellement filtrée ----------
    const expectations: Record<
      string,
      { statuses?: string[]; label: RegExp; kind: 'status' | 'timed' | 'finalized' | 'valid' | 'percent' }
    > = {
      brouillon: { statuses: ['brouillon'], label: /En attente/i, kind: 'status' },
      en_cours: { statuses: ['en_cours'], label: /En cours/i, kind: 'status' },
      en_pause: { statuses: ['en_pause'], label: /En pause/i, kind: 'status' },
      terminee: { statuses: ['terminee'], label: /Terminées/i, kind: 'status' },
      a_encaisser: { statuses: ['a_encaisser'], label: /À encaisser/i, kind: 'status' },
      payee: { statuses: ['payee'], label: /Encaissées/i, kind: 'status' },
      temps_moyen: { label: /Temps enregistré/i, kind: 'timed' },
      productivite: {
        statuses: ['terminee', 'a_encaisser', 'payee'],
        label: /Dossiers finalisés/i,
        kind: 'percent',
      },
      montant: { label: /Hors annulées/i, kind: 'valid' },
    };

    for (const [key, expected] of Object.entries(expectations)) {
      await openKpiView(page);
      const meta = snapshot[key];
      expect(meta, `KPI ${key} présent`).toBeTruthy();
      await page.locator(`.ivd-metric[data-kpi-key="${key}"]`).click();
      await expect(page.locator('.ivd-root'), `KPI ${key} ouvre la vue liste`).toHaveAttribute('data-view', 'ops');
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', meta.filter);
      await expect(page.locator('.ivd-filter-banner')).toContainText(expected.label);
      const count = await page.locator('.iv-card').count();
      await expect(page.locator('.ivd-filter-banner')).toContainText(`${count} intervention(s)`);
      const statuses = await page.locator('.iv-card').evaluateAll((els) =>
        els.map((e) => e.getAttribute('data-status') ?? ''),
      );
      if (expected.statuses) {
        for (const s of statuses) expect(expected.statuses, `statut filtré pour ${key}`).toContain(s);
      }
      if (expected.kind === 'status') {
        expect(count, `KPI ${key} : ${count} fiche(s) filtrée(s)`).toBe(meta.value);
      } else if (expected.kind === 'timed') {
        expect(count, 'liste « Temps enregistré » = fiches réellement chronométrées').toBe(timedExpected);
      } else if (expected.kind === 'percent' || expected.kind === 'finalized') {
        expect(count, 'liste « Dossiers finalisés » = fiches finalisées réelles').toBe(finalized);
      } else if (expected.kind === 'valid') {
        expect(count, 'liste « Hors annulées » = fiches valides réelles').toBe(nonCancelled);
        for (const s of statuses) expect(['annulee', 'refusee'], `hors annulées pour ${key}`).not.toContain(s);
      }
    }

    // ---------- Responsive : ordinateur / tablette / smartphone ----------
    await openKpiView(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: `${EVIDENCE}/01-kpi-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.screenshot({ path: `${EVIDENCE}/02-kpi-tablette.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/03-kpi-mobile.png`, fullPage: true });
    const noOverflow = await page.evaluate(() => {
      const root = document.querySelector('.ivd-root') as HTMLElement | null;
      if (!root) return false;
      return root.scrollWidth <= root.clientWidth + 1;
    });
    expect(noOverflow, 'aucun débordement horizontal de la vue KPI mobile').toBe(true);

    // Vue interventions mobile + carte + modale non coupée.
    await page.getByRole('tab', { name: /Vue interventions/i }).click();
    await page.getByLabel('Filtrer les interventions').selectOption('actives');
    const cardMobile = page.locator('.iv-card', { hasText: MOTIF_EDIT }).first();
    await expect(cardMobile).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: `${EVIDENCE}/04-interventions-mobile.png`, fullPage: true });
    await cardMobile.getByRole('button', { name: /pièces & mo/i }).click();
    const mobileDialog = page.getByRole('dialog', { name: /Pièces et main-d'œuvre/i });
    await expect(mobileDialog).toBeVisible({ timeout: 20_000 });
    await expect(mobileDialog.getByLabel(/Produit catalogue/i)).toBeEnabled({ timeout: 30_000 });
    const box = await mobileDialog.boundingBox();
    expect(box, 'modale mobile mesurable').toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    const modalNoOverflow = await mobileDialog.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1,
    );
    expect(modalNoOverflow, 'modale mobile sans débordement horizontal').toBe(true);
    await expect(mobileDialog.getByRole('button', { name: 'Fermer' })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/05-modale-mobile.png`, fullPage: false });
    await mobileDialog.getByRole('button', { name: 'Fermer' }).click();
    await expect(mobileDialog).toHaveCount(0);

    await page.setViewportSize({ width: 820, height: 1180 });
    await page.screenshot({ path: `${EVIDENCE}/06-interventions-tablette.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: `${EVIDENCE}/07-interventions-desktop.png`, fullPage: true });

    const modaleError = await page.locator('.ivd-alert-error').count();
    expect(modaleError, 'aucune alerte erreur après actions réelles').toBe(0);
  });

  test('page supervision Interventions — rendu KPI et filtrage réel', async ({ page }) => {
    test.skip(!CAIS_EMAIL || !CAIS_PASS, 'E2E_CAISSIER_EMAIL/PASSWORD requis (.env.playwright.local)');
    test.setTimeout(180_000);
    page.on('dialog', (d) => { void d.accept(); });

    await login(page, CAIS_EMAIL, CAIS_PASS);
    await page.goto('/tableau-de-bord/interventions/');
    await expect(page.getByRole('heading', { name: /^Interventions$/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: /File caisse — À encaisser/i })).toBeVisible();
    await expect(page.locator('.ivd-root')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.ivd-alert-error')).toHaveCount(0);

    await openKpiView(page);
    const snapshot = await readKpis(page);
    expect(snapshot.total.value).toBeGreaterThanOrEqual(0);
    const totalMetric = page.locator('.ivd-metric[data-kpi-key="total"]');
    const totalCount = snapshot.total.value;
    await totalMetric.click();
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'all');
    await expect(page.locator('.iv-card')).toHaveCount(totalCount, { timeout: 15_000 });
    // RLS caissier : seules les fiches à encaisser sont visibles par ce rôle.
    const statuses = await page.locator('.iv-card').evaluateAll((els) =>
      els.map((e) => e.getAttribute('data-status')),
    );
    for (const s of statuses) expect(s, 'RLS caissier = a_encaisser uniquement').toBe('a_encaisser');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/08-supervision-mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: `${EVIDENCE}/09-supervision-desktop.png`, fullPage: true });
  });
});

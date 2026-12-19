import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * ACTION — Finalisation design KPI tactile (Staging réel uniquement).
 *
 * Preuves exécutées sur la build exportée servie localement (Staging Supabase) :
 *  - grille KPI compacte réelle : 8 colonnes grand écran tactile, 4 tablette,
 *    2 smartphone, adaptée à la largeur du conteneur (container queries) ;
 *  - chaque carte contient chiffre, libellé, icône et indicateur de couleur,
 *    avec une hauteur compacte et aucune dépendance au survol ;
 *  - parcours tactile complet : KPI → liste filtrée → fiche/modale →
 *    pièces STOCK + main-d'œuvre → modification → chronomètre → validation
 *    finale → file AUTO POS du caissier ;
 *  - matrice appareils : grand écran tactile, tablette portrait/paysage,
 *    smartphone portrait/paysage, ordinateur avec souris ;
 *  - zones tactiles ≥ 44 px, lisibilité, menus, boutons, défilement et
 *    absence de débordement horizontal.
 *
 * Aucun secret n'est journalisé ; comptes E2E chargés depuis
 * .env.playwright.local (E2E_TEST_*, E2E_CAISSIER_*).
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';
const CAIS_EMAIL = process.env.E2E_CAISSIER_EMAIL ?? '';
const CAIS_PASS = process.env.E2E_CAISSIER_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/interventions-kpi-tactile';
mkdirSync(EVIDENCE, { recursive: true });

type Device = {
  name: string;
  viewport: { width: number; height: number };
  hasTouch?: boolean;
  isMobile?: boolean;
  expectedCols: number;
};

const DEVICES: Device[] = [
  {
    name: 'grand-ecran-tactile',
    viewport: { width: 1920, height: 1080 },
    hasTouch: true,
    expectedCols: 8,
  },
  {
    name: 'tablette-portrait',
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: true,
    expectedCols: 4,
  },
  {
    name: 'tablette-paysage',
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
    expectedCols: 4,
  },
  {
    name: 'smartphone-portrait',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    expectedCols: 2,
  },
  {
    name: 'smartphone-paysage',
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    expectedCols: 2,
  },
  {
    name: 'ordinateur-souris',
    viewport: { width: 1280, height: 720 },
    hasTouch: false,
    isMobile: false,
    expectedCols: 8,
  },
];

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

async function waitForDashboardReady(page: Page, label: string) {
  await expect(page.locator('.ivd-loading'), `${label} : chargement Supabase terminé`).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('.ivd-alert-error'), `${label} : aucune erreur de chargement`).toHaveCount(0);
}

async function press(locator: Locator, touch: boolean) {
  if (touch) await locator.tap();
  else await locator.click();
}

type GridInspection = {
  total: number;
  rowCounts: number[];
  minWidth: number;
  minHeight: number;
  maxHeight: number;
  cards: Array<{
    width: number;
    height: number;
    valueFont: number;
    labelFont: number;
    hasIcon: boolean;
    hasLabel: boolean;
    hasValue: boolean;
    hasColorIndicator: boolean;
    clipped: boolean;
    text: string;
  }>;
};

async function inspectGrid(page: Page, selector: string): Promise<GridInspection> {
  return page.locator(selector).evaluateAll((els) => {
    const rows: Array<{ top: number; count: number }> = [];
    const cards = els.map((el) => {
      const rect = el.getBoundingClientRect();
      const existingRow = rows.find((row) => Math.abs(row.top - rect.top) < 4);
      if (existingRow) existingRow.count += 1;
      else rows.push({ top: rect.top, count: 1 });

      const valueEl = el.querySelector('.ivd-kpi-value');
      const labelEl = el.querySelector('.ivd-kpi-label');
      const iconEl = el.querySelector('.ivd-kpi-icon');
      const before = getComputedStyle(el, '::before');
      const indicatorColor = getComputedStyle(el).getPropertyValue('--tone').trim();
      const beforeBg = before.backgroundColor;
      const hasColorIndicator =
        Boolean(indicatorColor) &&
        parseFloat(before.width) >= 2 &&
        beforeBg !== 'rgba(0, 0, 0, 0)' &&
        beforeBg !== 'transparent';
      const valueRect = valueEl?.getBoundingClientRect();
      const labelRect = labelEl?.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        valueFont: valueEl ? parseFloat(getComputedStyle(valueEl).fontSize) : 0,
        labelFont: labelEl ? parseFloat(getComputedStyle(labelEl).fontSize) : 0,
        hasIcon: Boolean(iconEl && (iconEl.textContent ?? '').trim()),
        hasLabel: Boolean(labelEl && (labelEl.textContent ?? '').trim()),
        hasValue: Boolean(valueEl && (valueEl.textContent ?? '').trim()),
        hasColorIndicator,
        clipped:
          el.scrollWidth > el.clientWidth + 1 ||
          el.scrollHeight > el.clientHeight + 1 ||
          Boolean(valueEl && valueEl.scrollWidth > valueEl.clientWidth + 1) ||
          Boolean(labelEl && labelEl.scrollWidth > labelEl.clientWidth + 1) ||
          (valueRect ? valueRect.right > rect.right + 1 || valueRect.left < rect.left - 1 : false) ||
          (labelRect ? labelRect.right > rect.right + 1 || labelRect.left < rect.left - 1 : false),
        text: (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
      };
    });
    rows.sort((a, b) => a.top - b.top);
    return {
      total: cards.length,
      rowCounts: rows.map((row) => row.count),
      minWidth: Math.min(...cards.map((c) => c.width)),
      minHeight: Math.min(...cards.map((c) => c.height)),
      maxHeight: Math.max(...cards.map((c) => c.height)),
      cards,
    };
  });
}

async function checkNoHorizontalOverflow(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const root = document.querySelector('.ivd-root') as HTMLElement | null;
    const doc = document.documentElement;
    const rootRect = root?.getBoundingClientRect();
    const offenders = root
      ? Array.from(root.querySelectorAll('*'))
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) return false;
            return rootRect
              ? rect.right > rootRect.right + 1 || rect.left < rootRect.left - 1
              : false;
          })
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`)
          .slice(0, 5)
      : [];
    return {
      docOverflow: doc.scrollWidth - window.innerWidth,
      rootOverflow: root ? root.scrollWidth - root.clientWidth : 0,
      rootRightOverflow: rootRect ? rootRect.right - window.innerWidth : 0,
      rootSW: root?.scrollWidth ?? 0,
      rootCW: root?.clientWidth ?? 0,
      rootRect: rootRect ? [Math.round(rootRect.left), Math.round(rootRect.right)] : null,
      offenders,
    };
  });
  const detail = JSON.stringify(result);
  expect(result.docOverflow, `${label} : pas de débordement document (${detail})`).toBeLessThanOrEqual(1);
  expect(result.rootOverflow, `${label} : pas de débordement racine (${detail})`).toBeLessThanOrEqual(1);
  expect(result.rootRightOverflow, `${label} : racine dans le viewport (${detail})`).toBeLessThanOrEqual(1);
  expect(result.offenders, `${label} : aucun élément hors cadre (${detail})`).toEqual([]);
}

async function checkTouchTargets(page: Page, label: string) {
  const targets = await page.evaluate(() => {
    const selector =
      '.iv-page .iv-navlink, .iv-page .iv-btn, .ivd-root button, .ivd-root a.iv-btn, .ivd-root .ivd-tab, .ivd-root select, .ivd-root input, .ivd-root textarea';
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((el) => {
        if (el.getClientRects().length === 0) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none';
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          tag: el.tagName,
          cls: String(el.className).slice(0, 50),
          text: (el.textContent ?? '').trim().slice(0, 30),
          width: rect.width,
          height: rect.height,
        };
      });
  });
  expect(targets.length, `${label} : commandes tactiles présentes`).toBeGreaterThan(0);
  for (const target of targets) {
    expect(target.height, `${label} : hauteur tactile ≥ 44 px (${target.tag}.${target.cls} ${target.text})`).toBeGreaterThanOrEqual(43.5);
  }
}

async function openEditablePairModal(page: Page, touch: boolean, label: string) {
  const editableCard = page
    .locator('.ivd-card')
    .filter({ has: page.getByRole('button', { name: /pièces & mo/i }) })
    .first();
  await expect(editableCard, `${label} : une fiche éditable existe`).toBeVisible({ timeout: 30_000 });
  await press(editableCard.getByRole('button', { name: /pièces & mo/i }), touch);
  const dialog = page.getByRole('dialog', { name: /Pièces et main-d'œuvre/i });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByLabel(/Produit catalogue/i)).toBeVisible({ timeout: 30_000 });
  return dialog;
}

test.describe('Interventions — KPI tactiles compacts (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS, 'E2E_TEST_EMAIL/PASSWORD requis (.env.playwright.local)');

  test('grand écran tactile — KPI 8 colonnes et parcours complet au doigt jusqu’à AUTO POS', async ({ browser }) => {
    test.setTimeout(420_000);
    const ctx = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      hasTouch: true,
    });
    const page = await ctx.newPage();
    page.on('dialog', (dialog) => { void dialog.accept(); });
    page.on('pageerror', (err) => { throw err; });

    const RUN = Date.now().toString().slice(-6);
    const MOTIF = `KPI tactile ${RUN}`;
    const MOTIF_EDIT = `${MOTIF} modifié`;
    const MO = `Main-d'œuvre tactile ${RUN}`;

    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/');
    await expect(page.locator('.ivd-mini-kpi')).toHaveCount(8, { timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await waitForDashboardReady(page, 'grand écran tactile');

    // ---------- Grille compacte 8 colonnes + attributs des cartes ----------
    const compact = await inspectGrid(page, '.ivd-mini-kpi');
    expect(compact.total).toBe(8);
    expect(compact.rowCounts, 'grand écran tactile : 8 KPI sur une ligne').toEqual([8]);
    expect(compact.minWidth, 'cartes tactiles assez larges').toBeGreaterThanOrEqual(120);
    expect(compact.minHeight, 'hauteur tactile minimale').toBeGreaterThanOrEqual(44);
    expect(compact.maxHeight, 'hauteur compacte').toBeLessThanOrEqual(100);
    for (const card of compact.cards) {
      expect(card.hasIcon, 'icône présente').toBe(true);
      expect(card.hasLabel, 'libellé présent').toBe(true);
      expect(card.hasValue, 'chiffre présent').toBe(true);
      expect(card.hasColorIndicator, 'indicateur de couleur présent').toBe(true);
      expect(card.valueFont, 'chiffre principal lisible').toBeGreaterThanOrEqual(18);
      expect(card.labelFont, 'libellé lisible').toBeGreaterThanOrEqual(9);
      expect(card.clipped, `carte non tronquée (${card.text})`).toBe(false);
    }
    await checkNoHorizontalOverflow(page, 'grand écran tactile — interventions');
    await checkTouchTargets(page, 'grand écran tactile — interventions');
    await page.locator('.ivd-kpi-wrap').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${EVIDENCE}/01-grand-ecran-tactile-ops.png`, fullPage: false });

    // ---------- Vue KPI animés : 8 colonnes, 10 cartes compactes ----------
    await press(page.getByRole('tab', { name: /Vue KPI animés/i }), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-view', 'kpi');
    await expect(page.locator('.ivd-metric')).toHaveCount(10);
    const metrics = await inspectGrid(page, '.ivd-metric');
    expect(metrics.rowCounts, 'KPI détaillés : 8 par ligne').toEqual([8, 2]);
    expect(metrics.maxHeight, 'KPI détaillés compacts').toBeLessThanOrEqual(100);
    for (const card of metrics.cards) {
      expect(card.hasIcon && card.hasLabel && card.hasValue && card.hasColorIndicator).toBe(true);
      expect(card.valueFont).toBeGreaterThanOrEqual(18);
      expect(card.clipped).toBe(false);
    }
    await checkNoHorizontalOverflow(page, 'grand écran tactile — vue KPI');
    await checkTouchTargets(page, 'grand écran tactile — vue KPI');
    await page.screenshot({ path: `${EVIDENCE}/02-grand-ecran-tactile-kpi.png`, fullPage: false });

    // Toucher une carte KPI ouvre la liste réellement filtrée.
    await press(page.locator('.ivd-metric[data-kpi-key="en_cours"]'), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-view', 'ops');
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'en_cours');
    const filteredStatuses = await page.locator('.iv-card').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-status')),
    );
    for (const status of filteredStatuses) expect(status).toBe('en_cours');
    await press(page.getByRole('button', { name: 'Dossiers actifs' }), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'actives');

    // ---------- Création d'une fiche réelle au doigt ----------
    await press(
      page.getByRole('link', { name: /nouvelle intervention/i }).first(),
      true,
    );
    await expect(page.getByRole('heading', { name: 'Nouvelle intervention' })).toBeVisible({ timeout: 30_000 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);
    await page.getByLabel(/Kilométrage actuel/i).fill('125000');
    await press(page.getByRole('button', { name: /Créer la fiche intervention/i }), true);
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.locator('.iv-badge')).toHaveText('En attente');
    const ref = (await card.locator('.iv-ref').innerText()).trim();
    expect(ref).toMatch(/^INT-\d{8}-\d{2}$/);

    // Filtre tactile réel : En cours masque la fiche en attente ; En attente la réaffiche.
    await press(page.locator('.ivd-mini-kpi[data-kpi-key="en_cours"]'), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'en_cours');
    await expect(page.locator('.iv-card', { hasText: MOTIF })).toHaveCount(0);
    await press(page.locator('.ivd-mini-kpi[data-kpi-key="brouillon"]'), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'brouillon');
    await expect(card).toBeVisible();
    await press(page.locator('.ivd-mini-kpi[data-kpi-key="brouillon"]'), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'actives');

    // ---------- Pièces STOCK + main-d'œuvre via modale tactile ----------
    await press(card.getByRole('button', { name: /pièces & mo/i }), true);
    const quickDialog = page.getByRole('dialog', { name: /Pièces et main-d'œuvre/i });
    await expect(quickDialog).toBeVisible({ timeout: 20_000 });
    const productSelect = quickDialog.getByLabel(/Produit catalogue/i);
    await expect(productSelect).toBeEnabled({ timeout: 30_000 });
    const productId = await productSelect.locator('option').evaluateAll((opts) => {
      const enabled = opts.find((o) => (o as HTMLOptionElement).value && !(o as HTMLOptionElement).disabled);
      return enabled ? (enabled as HTMLOptionElement).value : '';
    });
    expect(productId, 'produit réel du catalogue STOCK disponible').toBeTruthy();
    await productSelect.selectOption(productId);
    await press(quickDialog.getByRole('button', { name: /ajouter pièce/i }), true);
    await expect(quickDialog.locator('.ivd-qitem').first()).toBeVisible({ timeout: 30_000 });
    await quickDialog.getByPlaceholder('Libellé').fill(MO);
    await quickDialog.getByLabel(/Montant \(DH\)/i).fill('150');
    await press(quickDialog.getByRole('button', { name: /enregistrer mo/i }), true);
    await expect(quickDialog.locator('.ivd-qitem.is-mo')).toHaveCount(1, { timeout: 30_000 });
    await expect(quickDialog.locator('.ivd-qitem.is-mo')).toContainText(MO);
    await expect(quickDialog.locator('.ivd-qitem.is-mo')).toContainText('150.00 DH');
    await page.screenshot({ path: `${EVIDENCE}/03-grand-ecran-tactile-modale.png`, fullPage: false });
    await press(quickDialog.getByRole('button', { name: 'Fermer' }), true);
    await expect(quickDialog).toHaveCount(0);

    // ---------- Modification + enregistrement tactile ----------
    await press(card.getByRole('button', { name: /^Modifier$/ }), true);
    const editDialog = page.getByRole('dialog', { name: /Modifier INT-/i });
    await expect(editDialog).toBeVisible({ timeout: 20_000 });
    await editDialog.getByLabel(/Description/i).fill(MOTIF_EDIT);
    await press(editDialog.getByRole('button', { name: /^Enregistrer$/ }), true);
    await expect(editDialog).toHaveCount(0, { timeout: 30_000 });
    await expect(card).toContainText(MOTIF_EDIT, { timeout: 30_000 });
    await expect(card.locator('.ivd-fin')).toContainText('150.00 DH');

    // ---------- Chronomètre tactile ----------
    await press(card.getByRole('button', { name: 'Démarrer', exact: true }), true);
    await expect(card.locator('.iv-badge')).toHaveText('En cours', { timeout: 30_000 });
    await press(card.getByRole('button', { name: 'Pause', exact: true }), true);
    await expect(card.locator('.iv-badge')).toHaveText('En pause', { timeout: 30_000 });
    await press(card.getByRole('button', { name: 'Reprendre', exact: true }), true);
    await expect(card.locator('.iv-badge')).toHaveText('En cours', { timeout: 30_000 });

    // Accès à la fiche en touchant le corps de la carte (hors boutons).
    await press(card.locator('.ivd-card-title'), true);
    await page.waitForURL(/\/employe\/interventions\/detail\//, { timeout: 60_000 });
    await page.goBack();
    await page.waitForURL(/\/employe\/interventions\/?$/);
    await expect(page.locator('.iv-card', { hasText: ref })).toBeVisible({ timeout: 30_000 });

    // ---------- Validation et terminaison tactiles → AUTO POS ----------
    const liveCard = page.locator('.iv-card', { hasText: ref }).first();
    await expect(liveCard.locator('.iv-badge')).toHaveText('En cours', { timeout: 30_000 });
    await press(liveCard.getByRole('button', { name: /Valider et terminer/i }), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'actives');
    await press(page.locator('.ivd-mini-kpi[data-kpi-key="a_encaisser"]'), true);
    await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'a_encaisser');
    const transferredCard = page.locator('.iv-card', { hasText: ref }).first();
    await expect(transferredCard, 'fiche transférée vers la file AUTO POS').toBeVisible({ timeout: 30_000 });
    await expect(transferredCard.locator('.iv-badge')).toHaveText('À encaisser');
    await expect(transferredCard).toContainText(/Transférée à AUTO POS/i);
    await expect(page.locator('.ivd-alert-error')).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/04-grand-ecran-tactile-transferte.png`, fullPage: false });

    // ---------- Vérification réelle côté caissier AUTO POS ----------
    if (CAIS_EMAIL && CAIS_PASS) {
      const caissierCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        hasTouch: true,
      });
      const caissierPage = await caissierCtx.newPage();
      await login(caissierPage, CAIS_EMAIL, CAIS_PASS);
      await caissierPage.goto('/tableau-de-bord/interventions/a-encaisser/');
      await expect(caissierPage.getByRole('heading', { name: /Interventions à encaisser/i })).toBeVisible({ timeout: 30_000 });
      await expect(caissierPage.getByText(ref).first(), 'fiche visible dans la file caisse').toBeVisible({ timeout: 30_000 });
      await expect(caissierPage.getByText(/150\.00 DH/).first(), 'total transmis à la caisse').toBeVisible({ timeout: 15_000 });
      await caissierPage.screenshot({ path: `${EVIDENCE}/05-file-caisse-auto-pos.png`, fullPage: true });
      await caissierCtx.close();
    }

    await ctx.close();
  });

  test('matrice appareils — grilles 8/4/2, lisibilité, zones tactiles, menus, défilement et modales', async ({ browser }) => {
    test.setTimeout(480_000);

    // Authentification unique puis réutilisation de la session sur chaque appareil.
    const authCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const authPage = await authCtx.newPage();
    await login(authPage, EMP_EMAIL, EMP_PASS);
    const storageState = await authCtx.storageState();
    await authCtx.close();

    for (const device of DEVICES) {
      const ctx = await browser.newContext({
        viewport: device.viewport,
        hasTouch: Boolean(device.hasTouch),
        isMobile: Boolean(device.isMobile),
        storageState,
      });
      const page = await ctx.newPage();
      const touch = Boolean(device.hasTouch);
      const label = device.name;

      await page.goto('/employe/interventions/');
      await expect(page.locator('.ivd-mini-kpi')).toHaveCount(8, { timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await waitForDashboardReady(page, label);

      // Pointeur réellement tactile ou souris selon le contexte.
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      expect(coarse, `${label} : type de pointeur`).toBe(touch);

      // 1. Grille compacte : 8 / 4 / 2 colonnes.
      const compact = await inspectGrid(page, '.ivd-mini-kpi');
      expect(compact.total, `${label} : 8 KPI compacts`).toBe(8);
      expect(compact.rowCounts, `${label} : ${device.expectedCols} KPI par ligne`).toEqual(
        device.expectedCols === 8 ? [8] : device.expectedCols === 4 ? [4, 4] : [2, 2, 2, 2],
      );
      expect(compact.minWidth, `${label} : largeur carte ≥ 120 px`).toBeGreaterThanOrEqual(120);
      expect(compact.minHeight, `${label} : hauteur tactile ≥ 44 px`).toBeGreaterThanOrEqual(44);
      expect(compact.maxHeight, `${label} : hauteur compacte ≤ 100 px`).toBeLessThanOrEqual(100);
      for (const card of compact.cards) {
        expect(card.hasIcon && card.hasLabel && card.hasValue && card.hasColorIndicator, `${label} : anatomie complète de la carte`).toBe(true);
        expect(card.valueFont, `${label} : chiffre lisible`).toBeGreaterThanOrEqual(18);
        expect(card.labelFont, `${label} : libellé lisible`).toBeGreaterThanOrEqual(9);
        expect(card.clipped, `${label} : carte non tronquée (${card.text})`).toBe(false);
      }
      await checkNoHorizontalOverflow(page, `${label} — ops`);
      await checkTouchTargets(page, `${label} — ops`);
      await page.locator('.ivd-kpi-wrap').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${EVIDENCE}/device-${label}-ops.png`, fullPage: false });

      // 2. Défilement vertical réel de la page.
      const scroll = await page.evaluate(() => {
        const el = document.scrollingElement as HTMLElement;
        const before = window.scrollY;
        window.scrollTo(0, Math.min(500, el.scrollHeight - window.innerHeight));
        const after = window.scrollY;
        window.scrollTo(0, before);
        return { scrollHeight: el.scrollHeight, innerHeight: window.innerHeight, after };
      });
      expect(scroll.scrollHeight, `${label} : page défilable`).toBeGreaterThan(scroll.innerHeight);
      expect(scroll.after, `${label} : défilement effectif`).toBeGreaterThan(0);

      // 3. Menu de filtrage réel + KPI tactile (sans survol).
      const filterSelect = page.getByLabel('Filtrer les interventions');
      await expect(filterSelect).toBeVisible();
      await filterSelect.selectOption('en_cours');
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'en_cours');
      for (const status of await page.locator('.iv-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))) {
        expect(status, `${label} : filtre menu réel`).toBe('en_cours');
      }
      await filterSelect.selectOption('actives');
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'actives');

      await press(page.locator('.ivd-mini-kpi[data-kpi-key="en_cours"]'), touch);
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'en_cours');
      await press(page.locator('.ivd-mini-kpi[data-kpi-key="en_cours"]'), touch);
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'actives');

      // 4. Vue KPI animés : même grille 8 / 4 / 2 et cartes compactes.
      await press(page.getByRole('tab', { name: /Vue KPI animés/i }), touch);
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-view', 'kpi');
      await expect(page.locator('.ivd-metric')).toHaveCount(10);
      const metrics = await inspectGrid(page, '.ivd-metric');
      expect(metrics.rowCounts, `${label} : KPI détaillés ${device.expectedCols} par ligne`).toEqual(
        device.expectedCols === 8
          ? [8, 2]
          : device.expectedCols === 4
            ? [4, 4, 2]
            : [2, 2, 2, 2, 2],
      );
      expect(metrics.maxHeight, `${label} : KPI détaillés compacts`).toBeLessThanOrEqual(100);
      for (const card of metrics.cards) {
        expect(card.hasIcon && card.hasLabel && card.hasValue && card.hasColorIndicator).toBe(true);
        expect(card.valueFont).toBeGreaterThanOrEqual(18);
        expect(card.clipped).toBe(false);
      }
      await checkNoHorizontalOverflow(page, `${label} — kpi`);
      await checkTouchTargets(page, `${label} — kpi`);
      await page.locator('.ivd-kpi-wrap').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${EVIDENCE}/device-${label}-kpi.png`, fullPage: false });

      await press(page.locator('.ivd-metric[data-kpi-key="total"]'), touch);
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-view', 'ops');
      await expect(page.locator('.ivd-root')).toHaveAttribute('data-active-filter', 'all');
      await expect(page.locator('.ivd-filter-banner')).toContainText(/Toutes les interventions/i);

      // 5. Modale tactile : dans le viewport, boutons ≥ 44 px, contenu défilable, sans débordement.
      const dialog = await openEditablePairModal(page, touch, label);
      const dialogBox = await dialog.boundingBox();
      expect(dialogBox, `${label} : modale mesurable`).toBeTruthy();
      expect(dialogBox!.x, `${label} : modale dans le viewport (gauche)`).toBeGreaterThanOrEqual(-1);
      expect(dialogBox!.x + dialogBox!.width, `${label} : modale dans le viewport (droite)`).toBeLessThanOrEqual(
        device.viewport.width + 1,
      );
      const modalScroll = await dialog.evaluate((el) => {
        const before = el.scrollTop;
        const max = el.scrollHeight - el.clientHeight;
        el.scrollTop = max;
        const after = el.scrollTop;
        el.scrollTop = before;
        return {
          overflow: el.scrollWidth - el.clientWidth,
          scrollable: max > 0,
          scrolled: after,
        };
      });
      expect(modalScroll.overflow, `${label} : pas de débordement horizontal modale`).toBeLessThanOrEqual(1);
      if (device.name === 'smartphone-paysage' || device.name === 'smartphone-portrait') {
        expect(modalScroll.scrollable, `${label} : modale défilable sur smartphone`).toBe(true);
        expect(modalScroll.scrolled, `${label} : défilement réel de la modale`).toBeGreaterThan(0);
        await page.screenshot({ path: `${EVIDENCE}/device-${label}-modale.png`, fullPage: false });
      }
      const modalTargets = await dialog.locator('button, input, select, textarea').evaluateAll((els) =>
        els.map((el) => {
          const rect = el.getBoundingClientRect();
          return { tag: el.tagName, text: (el.textContent ?? '').trim().slice(0, 20), height: rect.height, width: rect.width };
        }),
      );
      for (const target of modalTargets) {
        if (target.width === 0 || target.height === 0) continue;
        expect(target.height, `${label} : cible modale ≥ 44 px (${target.tag} ${target.text})`).toBeGreaterThanOrEqual(43.5);
      }
      await press(dialog.getByRole('button', { name: 'Fermer' }), touch);
      await expect(dialog).toHaveCount(0);

      await expect(page.locator('.ivd-alert-error')).toHaveCount(0);
      await ctx.close();
    }
  });
});

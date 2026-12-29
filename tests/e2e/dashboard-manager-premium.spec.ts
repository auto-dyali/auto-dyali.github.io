import { test, expect, type Page } from '@playwright/test';
import {
  installResponsiveMocks,
  TEST_EMAILS,
  SUPABASE_GLOB,
} from './fixtures/responsive-fixtures';

/**
 * Dashboard Manager — refonte visuelle compacte premium.
 *
 * AUTHENTIFICATION SIMULÉE + DONNÉES FICTIVES : toutes les requêtes Supabase
 * sont interceptées localement (aucun appel réel, aucune données de production,
 * aucune mutation). Ces tests valident la présentation, la conservation des
 * 8 KPI, la recherche compacte, le retrait du bloc visuel Mini-POS et le
 * responsive. Ils ne remplacent pas une validation métier avec données réelles.
 */

const NOW = new Date();
function isoDaysAgo(days: number, h = 10, m = 15) {
  const d = new Date(NOW);
  d.setDate(d.getDate() - days);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
function isoMonthOffset(months: number, day = 12) {
  const d = new Date(NOW.getFullYear(), NOW.getMonth() - months, day, 10, 0, 0);
  return d.toISOString();
}
const tomorrow = new Date(NOW);
tomorrow.setDate(tomorrow.getDate() + 1);
tomorrow.setHours(9, 30, 0, 0);

type MockRow = Record<string, unknown>;

const DASH_TABLES: Record<string, MockRow[]> = {
  sales: [
    { id: 's1', establishment_id: 'est-1', reference: 'V-2026-1042', total: 18500, paid_total: 18500, status: 'paid', created_at: isoDaysAgo(0, 9, 42) },
    { id: 's2', establishment_id: 'est-1', reference: 'V-2026-1041', total: 7400, paid_total: 4000, status: 'partial', created_at: isoDaysAgo(0, 8, 15) },
    { id: 's3', establishment_id: 'est-1', reference: 'V-2026-1040', total: 12300, paid_total: 12300, status: 'paid', created_at: isoDaysAgo(1, 16, 5) },
    { id: 's4', establishment_id: 'est-1', reference: 'V-2026-1039', total: 3200, paid_total: 0, status: 'refunded', created_at: isoDaysAgo(2, 11, 30) },
    { id: 's5', establishment_id: 'est-1', reference: 'V-2026-0900', total: 24500, paid_total: 24500, status: 'paid', created_at: isoMonthOffset(1) },
    { id: 's6', establishment_id: 'est-1', reference: 'V-2026-0750', total: 16800, paid_total: 16800, status: 'paid', created_at: isoMonthOffset(2) },
    { id: 's7', establishment_id: 'est-1', reference: 'V-2026-0600', total: 21400, paid_total: 21400, status: 'paid', created_at: isoMonthOffset(3) },
  ],
  expenses: [
    { id: 'e1', establishment_id: 'est-1', amount: 4300, created_at: isoDaysAgo(0, 9, 0) },
    { id: 'e2', establishment_id: 'est-1', amount: 1850, created_at: isoDaysAgo(3, 14, 0) },
    { id: 'e3', establishment_id: 'est-1', amount: 2600, created_at: isoMonthOffset(1, 8) },
  ],
  work_orders: [
    { id: 'w1', establishment_id: 'est-1', reference: 'INT-2026-0042', total_amount: 4200, status: 'in_progress', opened_at: isoDaysAgo(0, 8, 30), vehicles: [{ plate: '12345-A-1' }] },
    { id: 'w2', establishment_id: 'est-1', reference: 'INT-2026-0041', total_amount: 1850, status: 'waiting_parts', opened_at: isoDaysAgo(1, 15, 0), vehicles: [{ plate: '67890-B-2' }] },
    { id: 'w3', establishment_id: 'est-1', reference: 'INT-2026-0038', total_amount: 9900, status: 'delivered', opened_at: isoDaysAgo(4, 10, 0), vehicles: [{ plate: '11111-C-3' }] },
  ],
  purchase_orders: [
    { id: 'a1', establishment_id: 'est-1', reference: 'BC-2026-0115', total_amount: 12400, status: 'received', ordered_at: isoDaysAgo(0, 11, 20) },
    { id: 'a2', establishment_id: 'est-1', reference: 'BC-2026-0114', total_amount: 5300, status: 'pending', ordered_at: isoDaysAgo(2, 9, 45) },
  ],
  sale_items: [
    { id: 'si1', sale_id: 's1', product_id: 'p1', quantity: 4, unit_price: 1200 },
    { id: 'si2', sale_id: 's1', product_id: 'p2', quantity: 2, unit_price: 6500 },
    { id: 'si3', sale_id: 's2', product_id: 'p2', quantity: 1, unit_price: 6500 },
    { id: 'si4', sale_id: 's3', product_id: 'p1', quantity: 2, unit_price: 1200 },
    { id: 'si5', sale_id: 's3', product_id: 'p2', quantity: 1, unit_price: 6500 },
    { id: 'si6', sale_id: 's4', product_id: 'p1', quantity: 2, unit_price: 1200 },
  ],
  appointments: [
    { id: 'rdv1', establishment_id: 'est-1', slot_start: tomorrow.toISOString() },
    { id: 'rdv2', establishment_id: 'est-1', slot_start: new Date(tomorrow.getTime() + 3600_000).toISOString() },
  ],
};

async function installDashMocks(page: Page) {
  await installResponsiveMocks(page, 'manager');
  await page.route(SUPABASE_GLOB, async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() === 'GET') {
      const match = url.match(/\/rest\/v1\/([a-z_]+)(\?|$)/);
      const table = match?.[1];
      if (table && DASH_TABLES[table]) {
        let rows = DASH_TABLES[table].slice();
        const params = new URL(url).searchParams;
        const est = params.get('establishment_id');
        if (est?.startsWith('eq.')) {
          rows = rows.filter((row) => String(row.establishment_id) === est.slice(3));
        }
        const status = params.get('status');
        if (status?.startsWith('in.(')) {
          const vals = status
            .slice(4, -1)
            .split(',')
            .map((v) => v.replace(/^"|"$/g, ''));
          rows = rows.filter((row) => vals.includes(String(row.status)));
        }
        const limit = params.get('limit');
        if (limit && /^\d+$/.test(limit)) rows = rows.slice(0, Number(limit));
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' },
          body: JSON.stringify(rows),
        });
      }
    }
    return route.fallback();
  });
}

async function ouvrirDashboard(page: Page) {
  await installDashMocks(page);
  await page.goto('/connexion/');
  await page.getByPlaceholder(/email/i).fill(TEST_EMAILS.manager);
  await page.getByPlaceholder(/mot de passe/i).fill('password123');
  await page.getByRole('button', { name: /se connecter|connexion/i }).click();
  await page.waitForURL((url) => url.pathname.includes('/tableau-de-bord'), { timeout: 20_000 });
  await page.waitForFunction(() => document.body.innerText.includes('Évolution Financière'), undefined, { timeout: 20_000 });
  await page.waitForFunction(
    () => !document.body.innerText.includes('Chargement des alertes') && !document.body.innerText.includes('Chargement de l’activité'),
    undefined,
    { timeout: 15_000 },
  );
  await page.waitForTimeout(400);
}

const KPI_ATTENDUS = [
  { titre: "Chiffre d'affaires", valeur: '100 900 MAD', href: '/tableau-de-bord/rapports' },
  { titre: 'Résultat intermédiaire', valeur: '69 350 MAD', href: '/tableau-de-bord/rapports' },
  { titre: 'Dépenses', valeur: '8 750 MAD', href: '/tableau-de-bord/caisse' },
  { titre: 'Interventions en cours', valeur: '0', href: '/tableau-de-bord/atelier' },
  { titre: 'Ventes', valeur: '6', href: '/tableau-de-bord/historique-ventes' },
  { titre: 'Valeur du stock', valeur: '56 000 MAD', href: '/tableau-de-bord/stock' },
  { titre: 'Créances clients', valeur: '15 000 MAD', href: '/tableau-de-bord/creances' },
  { titre: 'Trésorerie', valeur: '88 750 MAD', href: '/tableau-de-bord/caisse' },
];

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 720 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-414', width: 414, height: 896 },
  { name: 'tablette-768', width: 768, height: 1024 },
  { name: 'tablette-1024', width: 1024, height: 768 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

test.describe('Dashboard Manager — KPI et structure', () => {
  test('les 8 KPI restent présents, identiques et lisibles (1440×900)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ouvrirDashboard(page);

    const cartes = page.locator('main .dash-kpi');
    await expect(cartes).toHaveCount(8);
    for (let i = 0; i < KPI_ATTENDUS.length; i += 1) {
      const attendu = KPI_ATTENDUS[i];
      const carte = cartes.nth(i);
      await expect(carte).toBeVisible();
      await expect(carte).toHaveAttribute('href', new RegExp(`${attendu.href.replace('/', '\\/')}/?$`));
      const contenu = await carte.evaluate((el) => {
        const normaliser = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
        return {
          texte: normaliser(el.textContent),
          valeur: normaliser(el.querySelector('.dash-kpi__value')?.textContent),
        };
      });
      expect(contenu.texte).toContain(attendu.titre);
      expect(contenu.valeur).toBe(attendu.valeur);
    }

    // Sous-métriques du CA conservées (mêmes calculs, même affichage).
    await expect(cartes.nth(0)).toContainText('Encaissé');
    await expect(cartes.nth(0)).toContainText('97 500 MAD');
    await expect(cartes.nth(0)).toContainText('Ventes valides');
    await expect(cartes.nth(0)).toContainText('6');

    // Variations/libellés d'origine conservés.
    const texteComplet = await page.locator('main .dash-kpi-grid').innerText();
    for (const variation of [
      'Ventes hors annulées / remboursées',
      'CA − coût marchandises − dépenses',
      'Total des dépenses Supabase',
      'Ordres en cours',
      'Ventes enregistrées',
      "Stock × prix d'achat",
      'Soldes clients (balance_due)',
      'Encaissé moins dépenses',
    ]) {
      expect(texteComplet).toContain(variation);
    }

    // Présentation homogène : 8 cartes de même largeur et même hauteur.
    const dims = await cartes.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const value = el.querySelector('.dash-kpi__value') as HTMLElement | null;
        const vr = value?.getBoundingClientRect();
        const cs = value ? getComputedStyle(value) : null;
        return {
          w: Math.round(r.width * 10) / 10,
          h: Math.round(r.height * 10) / 10,
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          valueClipped:
            !!value &&
            (value.scrollWidth > value.clientWidth + 1 ||
              (cs?.overflowX === 'hidden' && value.scrollWidth > value.clientWidth + 1)),
          valueInside:
            !!vr && !!value && vr.left >= r.left - 0.5 && vr.right <= r.right + 0.5 && vr.bottom <= r.bottom + 0.5,
          fontSize: cs ? parseFloat(cs.fontSize) : 0,
        };
      }),
    );
    const largeurs = new Set(dims.map((d) => d.w));
    const hauteurs = new Set(dims.map((d) => d.h));
    expect(largeurs.size).toBe(1);
    expect(hauteurs.size).toBe(1);
    expect(dims[0].w).toBeGreaterThanOrEqual(200);
    expect(dims[0].h).toBeGreaterThanOrEqual(80);
    expect(dims[0].h).toBeLessThanOrEqual(130);
    for (const d of dims) {
      expect(d.valueClipped).toBe(false);
      expect(d.valueInside).toBe(true);
      expect(d.fontSize).toBeGreaterThanOrEqual(16);
    }

    // Ancienne hiérarchie 2 héros + 6 compacts retirée.
    await expect(page.locator('main .ad-kpi-hero')).toHaveCount(0);
    await expect(page.locator('main .ad-kpi-compact')).toHaveCount(0);
  });

  test('bandeau véhicule compact 75–95 px, identité AUTO DYALI sans doublon', async ({ page }) => {
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(vp);
      await ouvrirDashboard(page);
      const banniere = page.locator('section[aria-label="Présentation AUTO DYALI"]');
      await expect(banniere).toBeVisible();
      const infos = await banniere.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const h1 = el.querySelector('h1');
        const logo = Array.from(el.querySelectorAll('p')).find((p) => (p.textContent ?? '').includes('AUTO DYALI'));
        const image = el.querySelector('[class*="dash-hero__image"]') as HTMLElement | null;
        const h1r = h1?.getBoundingClientRect();
        const logor = logo?.getBoundingClientRect();
        return {
          h: Math.round(r.height * 10) / 10,
          w: Math.round(r.width * 10) / 10,
          titre: h1?.textContent?.trim() ?? '',
          titreVisible: !!h1r && h1r.width > 0 && h1r.height > 0,
          titreFont: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
          logo: logo?.textContent?.trim() ?? '',
          logoVisible: !!logor && logor.width > 0 && logor.height > 0,
          chevauchement: !!h1r && !!logor && h1r.right > logor.left + 1 && h1r.bottom > logor.top + 1,
          image: image ? getComputedStyle(image).backgroundImage : '',
          opacite: image ? parseFloat(getComputedStyle(image).opacity) : 1,
          texte: ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim(),
          nbTitres: (((el as HTMLElement).innerText || '').match(/Tableau de bord/g) || []).length,
        };
      });
      expect(infos.h).toBeGreaterThanOrEqual(75);
      expect(infos.h).toBeLessThanOrEqual(95);
      expect(infos.w).toBeGreaterThan(300);
      expect(infos.titre).toBe('Tableau de bord');
      expect(infos.titreVisible).toBe(true);
      expect(infos.titreFont).toBeGreaterThanOrEqual(18);
      expect(infos.logo).toBe('AUTO DYALI');
      expect(infos.logoVisible).toBe(true);
      expect(infos.chevauchement).toBe(false);
      expect(infos.texte).toContain('Vue d’ensemble de votre activité');
      expect(infos.image).toContain('car-premium.jpg');
      expect(infos.opacite).toBeGreaterThan(0.1);
      expect(infos.opacite).toBeLessThanOrEqual(0.5);
      expect(infos.nbTitres).toBe(1);
    }
  });
});

test.describe('Dashboard Manager — recherche globale compacte', () => {
  test('151 px au repos, ouverture flottante au focus sans déformer l’en-tête, soumission conservée', async ({ page }) => {
    const viewport = { width: 1440, height: 900 };
    await page.setViewportSize(viewport);
    await ouvrirDashboard(page);

    const form = page.locator('header form[role="search"]');
    await expect(form).toBeVisible();
    const repos = await form.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const input = el.querySelector('input') as HTMLInputElement;
      const icone = el.querySelector('.dash-search__icon') as HTMLElement;
      const ir = input.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const cs = getComputedStyle(input);
      if (ctx) ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
      const placeholderW = ctx ? ctx.measureText(input.placeholder).width : 0;
      return {
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        inputW: Math.round(ir.width * 10) / 10,
        inputH: Math.round(ir.height * 10) / 10,
        placeholder: input.placeholder,
        placeholderW: Math.round(placeholderW * 10) / 10,
        iconeW: icone.getBoundingClientRect().width,
        headerH: Math.round((document.querySelector('header')?.getBoundingClientRect().height ?? 0) * 10) / 10,
        bannerTop: Math.round((document.querySelector('section[aria-label="Présentation AUTO DYALI"]')?.getBoundingClientRect().top ?? 0) * 10) / 10,
      };
    });
    expect(repos.w).toBeLessThanOrEqual(151);
    expect(repos.w).toBeGreaterThanOrEqual(120);
    expect(repos.h).toBe(44);
    expect(repos.inputH).toBeGreaterThanOrEqual(44);
    expect(repos.iconeW).toBeGreaterThan(0);
    expect(repos.placeholder).toBe('Rechercher');
    expect(repos.placeholderW).toBeLessThanOrEqual(repos.inputW);

    // Ouverture au clic/focus : panneau flottant plus large, en-tête inchangé.
    await form.locator('input').click();
    await expect(form).toHaveClass(/is-open/);
    const ouvert = await form.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const input = el.querySelector('input') as HTMLInputElement;
      const ir = input.getBoundingClientRect();
      return {
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        inputW: Math.round(ir.width * 10) / 10,
        placeholder: input.placeholder,
        headerH: Math.round((document.querySelector('header')?.getBoundingClientRect().height ?? 0) * 10) / 10,
        bannerTop: Math.round((document.querySelector('section[aria-label="Présentation AUTO DYALI"]')?.getBoundingClientRect().top ?? 0) * 10) / 10,
        right: r.right,
        left: r.left,
        vw: window.innerWidth,
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      };
    });
    expect(ouvert.w).toBeGreaterThan(151);
    expect(ouvert.w).toBeLessThanOrEqual(420);
    expect(ouvert.inputW).toBeGreaterThanOrEqual(250);
    expect(ouvert.placeholder).toContain('Client, véhicule, plaque, téléphone');
    expect(Math.abs(ouvert.headerH - repos.headerH)).toBeLessThanOrEqual(1);
    expect(Math.abs(ouvert.bannerTop - repos.bannerTop)).toBeLessThanOrEqual(1);
    expect(ouvert.left).toBeGreaterThanOrEqual(0);
    expect(ouvert.right).toBeLessThanOrEqual(ouvert.vw);
    expect(ouvert.scrollW).toBe(ouvert.clientW);

    // Soumission conservée → /tableau-de-bord/clients/?q=…
    await form.locator('input').fill('Youssef');
    await form.locator('input').press('Enter');
    await page.waitForURL((url) => url.pathname.includes('/tableau-de-bord/clients') && url.searchParams.get('q') === 'Youssef', { timeout: 15_000 });

    // Retour dashboard : Échap referme le panneau sans déformer l'en-tête.
    await page.goto('/tableau-de-bord/');
    await page.waitForFunction(() => document.body.innerText.includes('Évolution Financière'), undefined, { timeout: 20_000 });
    await page.waitForFunction(() => !document.body.innerText.includes('Chargement des alertes'), undefined, { timeout: 15_000 });
    const formRetour = page.locator('header form[role="search"]');
    await formRetour.locator('input').click();
    await expect(formRetour).toHaveClass(/is-open/);
    await formRetour.locator('input').press('Escape');
    await expect(formRetour).not.toHaveClass(/is-open/);
    const apresEchap = await formRetour.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    });
    expect(apresEchap.w).toBeLessThanOrEqual(151);
    expect(apresEchap.h).toBe(44);
  });

  test('la limite de 151 px reste scopée à l’en-tête (formulaires de connexion intacts)', async ({ page }) => {
    await installResponsiveMocks(page, 'manager');
    // Desktop : champs de connexion pleine largeur (390 px), hors limite en-tête.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/connexion/');
    const email = page.getByPlaceholder(/email/i);
    await expect(email).toBeVisible();
    expect((await email.boundingBox())?.width ?? 0).toBeGreaterThan(250);
    // Aucune classe de la recherche d'en-tête n'est injectée dans la connexion
    // ni dans les champs métier : la limite 151 px reste scopée au dashboard.
    await expect(page.locator('.dash-search, .dash-search-zone')).toHaveCount(0);

    // Mobile : les champs de connexion conservent leur largeur adaptée (> 151 px).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const emailMobile = page.getByPlaceholder(/email/i);
    await expect(emailMobile).toBeVisible();
    expect((await emailMobile.boundingBox())?.width ?? 0).toBeGreaterThan(250);

    // Champ métier : le style existant n'est pas modifié par la refonte
    // (aucune règle .dash-search n'est présente hors dashboard).
    await emailMobile.fill(TEST_EMAILS.manager);
    await page.getByPlaceholder(/mot de passe/i).fill('password123');
    await page.getByRole('button', { name: /se connecter|connexion/i }).click();
    await page.waitForURL((url) => url.pathname.includes('/tableau-de-bord'), { timeout: 20_000 });
    await page.goto('/tableau-de-bord/clients/');
    const rechercheClients = page.locator('input[aria-label="Rechercher un client"]');
    await expect(rechercheClients).toBeVisible({ timeout: 15_000 });
    expect((await rechercheClients.boundingBox())?.width ?? 0).toBeGreaterThan(100);
    await expect(page.locator('.dash-search, .dash-search-zone')).toHaveCount(0);
  });
});

test.describe('Dashboard Manager — Mini-POS retiré, Point de Vente fonctionnel', () => {
  test('aucun bloc Mini-POS sur le dashboard ; Point de Vente accessible depuis le menu et les actions rapides', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await ouvrirDashboard(page);

    await expect(page.locator('#mini-pos')).toHaveCount(0);
    const mainText = await page.locator('main').innerText();
    expect(mainText).not.toMatch(/Mini-POS/i);
    await expect(page.locator('section[aria-label="Activité récente"]')).toBeVisible();
    await expect(page.locator('section[aria-label="Accès Rapide"]')).toBeVisible();

    // Navigation via le menu latéral vers le Point de Vente (composant intact).
    const lienMenu = page.locator('aside a[href*="/tableau-de-bord/point-de-vente"]').first();
    await expect(lienMenu).toBeVisible();
    await expect(lienMenu).toContainText(/Point de Vente/i);
    await lienMenu.click();
    await page.waitForURL((url) => url.pathname.includes('/tableau-de-bord/point-de-vente'), { timeout: 20_000 });
    await expect(page.getByText('AUTO POS').first()).toBeVisible({ timeout: 20_000 });

    // Retour dashboard : l'action rapide « Nouvelle Vente » ouvre aussi le POS.
    await page.goto('/tableau-de-bord/');
    await page.waitForFunction(() => document.body.innerText.includes('Accès Rapide'), undefined, { timeout: 20_000 });
    await page.getByRole('link', { name: /Nouvelle Vente/i }).click();
    await page.waitForURL((url) => url.pathname.includes('/tableau-de-bord/point-de-vente'), { timeout: 20_000 });
    await expect(page.getByText('AUTO POS').first()).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('Dashboard Manager — activité, alertes et actions rapides', () => {
  test('activité récente complète (référence, montant, date/heure, statut), alertes et actions rapides', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ouvrirDashboard(page);

    const activite = page.locator('section[aria-label="Activité récente"]');
    const items = activite.locator('li');
    await expect(items).toHaveCount(6);
    const texteActivite = (await activite.innerText()).replace(/\s+/g, ' ');
    for (const attendu of [
      'Achat #BC-2026-0115',
      '12 400 MAD',
      'Enregistré',
      'Vente #V-2026-1042',
      '18 500 MAD',
      'Terminée',
      'Intervention #INT-2026-0042',
      '4 200 MAD',
      'En cours',
      'Vente #V-2026-1041',
      '7 400 MAD',
      'Partielle',
      'Vente #V-2026-1040',
      '12 300 MAD',
      'Intervention #INT-2026-0041',
      '1 850 MAD',
    ]) {
      expect(texteActivite).toContain(attendu);
    }
    expect(texteActivite).toMatch(/\d{2} [a-zéû.]+ · \d{2}:\d{2}/i);
    expect(texteActivite).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);

    // Aucun texte tronqué et chaque ligne reste dans sa carte.
    const lignesOk = await items.evaluateAll((els) =>
      els.every((li) => {
        const r = li.getBoundingClientRect();
        const parent = li.closest('section')?.getBoundingClientRect();
        const dansSection = !!parent && r.left >= parent.left - 1 && r.right <= parent.right + 1;
        const textes = Array.from(li.querySelectorAll('p, strong, span'));
        const nonTronques = textes.every((t) => {
          const cs = getComputedStyle(t);
          return !(cs.overflowX === 'hidden' && t.scrollWidth > t.clientWidth + 1) && cs.textOverflow !== 'ellipsis';
        });
        return dansSection && nonTronques;
      }),
    );
    expect(lignesOk).toBe(true);

    const alertes = page.locator('section[aria-label="Alertes importantes"]');
    await expect(alertes.locator('li')).toHaveCount(3);
    const texteAlertes = (await alertes.innerText()).replace(/\s+/g, ' ');
    expect(texteAlertes).toContain('Stock faible');
    expect(texteAlertes).toContain('Plaquettes de frein BOSCH');
    expect(texteAlertes).toContain('Rendez-vous demain');
    expect(texteAlertes).toContain('Intervention en cours');
    expect(texteAlertes).toContain('INT-2026-0042');

    const acces = page.locator('section[aria-label="Accès Rapide"]');
    const liens = acces.locator('a');
    await expect(liens).toHaveCount(6);
    const actions = [
      { label: 'Nouvelle Vente', href: '/tableau-de-bord/point-de-vente' },
      { label: 'Nouvelle Intervention', href: '/tableau-de-bord/atelier' },
      { label: 'Gestion Stock', href: '/tableau-de-bord/stock' },
      { label: 'Rapport Financier', href: '/tableau-de-bord/rapports' },
      { label: 'Planning', href: '/tableau-de-bord/planning' },
      { label: 'Paramètres', href: '/tableau-de-bord/parametres' },
    ];
    for (let i = 0; i < actions.length; i += 1) {
      const lien = liens.nth(i);
      await expect(lien).toContainText(actions[i].label);
      await expect(lien).toHaveAttribute('href', new RegExp(actions[i].href.replace('/', '\\/') + '/?$'));
      const box = await lien.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(88);
    }

    // Zone E : activité large, actions rapides colonne étroite sur desktop.
    const [actBox, quickBox] = await Promise.all([activite.boundingBox(), acces.boundingBox()]);
    expect(actBox?.width ?? 0).toBeGreaterThan(quickBox?.width ?? 0);
  });
});

test.describe('Dashboard Manager — responsive', () => {
  for (const vp of VIEWPORTS) {
    test(`aucun débordement, contenu complet et lisible @ ${vp.name} (${vp.width}×${vp.height})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await ouvrirDashboard(page);

      const metriques = await page.evaluate(() => {
        const vw = window.innerWidth;
        const main = document.querySelector('main') as HTMLElement;
        const rect = (el: Element | null) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
        };
        const banniere = document.querySelector('section[aria-label="Présentation AUTO DYALI"]');
        const kpis = Array.from(document.querySelectorAll('main .dash-kpi'));
        const kpiInfos = kpis.map((el) => {
          const r = el.getBoundingClientRect();
          const value = el.querySelector('.dash-kpi__value') as HTMLElement | null;
          const valeurTexte = (value?.textContent ?? '').replace(/\s+/g, ' ').trim();
          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
            valeur: valeurTexte,
            valueClipped: value ? value.scrollWidth > value.clientWidth + 1 : true,
            valueInside:
              !!value && (() => {
                const vr = value.getBoundingClientRect();
                return vr.left >= r.left - 0.5 && vr.right <= r.right + 0.5 && vr.bottom <= r.bottom + 0.5;
              })(),
          };
        });
        let chevauchementKpi = false;
        for (let i = 0; i < kpiInfos.length; i += 1) {
          for (let j = i + 1; j < kpiInfos.length; j += 1) {
            const a = kpiInfos[i];
            const b = kpiInfos[j];
            if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) {
              chevauchementKpi = true;
            }
          }
        }
        const sections = {
          banniere: rect(banniere),
          activite: rect(document.querySelector('section[aria-label="Activité récente"]')),
          alertes: rect(document.querySelector('section[aria-label="Alertes importantes"]')),
          acces: rect(document.querySelector('section[aria-label="Accès Rapide"]')),
          evolution: rect(Array.from(document.querySelectorAll('main h2')).find((h) => /Évolution Financière/i.test(h.textContent ?? ''))?.closest('div') ?? null),
          repartition: rect(Array.from(document.querySelectorAll('main h2')).find((h) => /Répartition/i.test(h.textContent ?? ''))?.closest('div') ?? null),
        };
        const form = document.querySelector('header form[role="search"]') as HTMLElement | null;
        const formRect = form?.getBoundingClientRect();
        const formVisible = !!formRect && formRect.width > 0 && formRect.height > 0;
        const icone = form?.querySelector('.dash-search__icon') as HTMLElement | null;
        const iconeVisible = !!icone && icone.getBoundingClientRect().width > 0 && icone.getBoundingClientRect().height > 0;
        const input = form?.querySelector('input') as HTMLInputElement | null;
        const quickLinks = Array.from(document.querySelectorAll('section[aria-label="Accès Rapide"] a')).map((a) => {
          const r = a.getBoundingClientRect();
          return { w: r.width, h: r.height, right: r.right, left: r.left };
        });
        const dernierBloc = Math.max(
          ...Object.values(sections).map((s) => s?.bottom ?? 0),
        );
        const bodyCs = getComputedStyle(document.body);
        const mainCs = getComputedStyle(main);
        return {
          vw,
          innerWidth: window.innerWidth,
          docScrollW: document.documentElement.scrollWidth,
          bodyScrollW: document.body.scrollWidth,
          docScrollH: document.documentElement.scrollHeight,
          mainOverflow: `${bodyCs.overflowY}/${mainCs.overflowY}`,
          kpiCount: kpis.length,
          kpiInfos,
          chevauchementKpi,
          sections,
          dernierBloc,
          banniereH: banniere ? banniere.getBoundingClientRect().height : 0,
          bannerTexte: (banniere?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          formVisible,
          formW: formRect?.width ?? 0,
          formH: formRect?.height ?? 0,
          iconeVisible,
          placeholder: input?.placeholder ?? '',
          searchRight: formRect?.right ?? 0,
          searchLeft: formRect?.left ?? 0,
          miniPos: !!document.querySelector('#mini-pos') || /Mini-POS/i.test(main.innerText),
          quickLinks,
          scrollWMain: main.scrollWidth,
          clientWMain: main.clientWidth,
        };
      });

      // Aucun débordement horizontal, ni contenu masqué.
      expect(metriques.docScrollW).toBeLessThanOrEqual(metriques.innerWidth + 1);
      expect(metriques.bodyScrollW).toBeLessThanOrEqual(metriques.innerWidth + 1);
      expect(metriques.scrollWMain).toBeLessThanOrEqual(metriques.clientWMain + 1);
      expect(metriques.mainOverflow).not.toContain('hidden');
      expect(metriques.dernierBloc).toBeLessThanOrEqual(metriques.docScrollH + 1);

      // 8 KPI présents, valeurs exactes, aucune troncature, aucun chevauchement.
      expect(metriques.kpiCount).toBe(8);
      expect(metriques.kpiInfos.map((k) => k.valeur)).toEqual(KPI_ATTENDUS.map((k) => k.valeur));
      for (const k of metriques.kpiInfos) {
        expect(k.left).toBeGreaterThanOrEqual(-0.5);
        expect(k.right).toBeLessThanOrEqual(metriques.vw + 0.5);
        expect(k.w).toBeGreaterThanOrEqual(100);
        expect(k.h).toBeGreaterThanOrEqual(72);
        expect(k.valueClipped).toBe(false);
        expect(k.valueInside).toBe(true);
      }
      expect(metriques.chevauchementKpi).toBe(false);

      // Bannière compacte (desktop cible 75–95 px ; mobile/tablette reste sobre).
      expect(metriques.banniereH).toBeGreaterThanOrEqual(70);
      expect(metriques.banniereH).toBeLessThanOrEqual(95);
      expect(metriques.bannerTexte).toContain('Tableau de bord');
      expect(metriques.bannerTexte).toContain('AUTO DYALI');

      // Sections visibles et dans le viewport horizontal.
      for (const [nom, s] of Object.entries(metriques.sections)) {
        expect(s, `section ${nom} manquante @ ${vp.name}`).not.toBeNull();
        expect(s!.w, `section ${nom} vide @ ${vp.name}`).toBeGreaterThan(0);
        expect(s!.left, `section ${nom} déborde à gauche @ ${vp.name}`).toBeGreaterThanOrEqual(-0.5);
        expect(s!.right, `section ${nom} déborde à droite @ ${vp.name}`).toBeLessThanOrEqual(metriques.vw + 0.5);
      }

      // Recherche : ≤ 151 px au repos à partir de md (768 px), masquée en mobile comme avant.
      if (vp.width >= 768) {
        expect(metriques.formVisible).toBe(true);
        expect(metriques.formW).toBeLessThanOrEqual(151);
        expect(metriques.formH).toBe(44);
        expect(metriques.iconeVisible).toBe(true);
        expect(metriques.placeholder).toBe('Rechercher');
        expect(metriques.searchLeft).toBeGreaterThanOrEqual(0);
        expect(metriques.searchRight).toBeLessThanOrEqual(metriques.vw);
      } else {
        expect(metriques.formVisible).toBe(false);
      }

      // Actions rapides accessibles (cible tactile ≥ 44 px).
      expect(metriques.quickLinks).toHaveLength(6);
      for (const l of metriques.quickLinks) {
        expect(l.h).toBeGreaterThanOrEqual(44);
        expect(l.w).toBeGreaterThanOrEqual(44);
        expect(l.right).toBeLessThanOrEqual(metriques.vw + 0.5);
      }

      // Mini-POS absent sur toutes les résolutions.
      expect(metriques.miniPos).toBe(false);
    });
  }
});

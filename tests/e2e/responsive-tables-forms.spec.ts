import { test, expect, type Page } from '@playwright/test';
import { PAGES, VIEWPORTS, mockLogin } from './fixtures/responsive-fixtures';

/**
 * Validation responsive réelle — Tableaux, formulaires et modales (Session 3).
 *
 * IMPORTANT — AUTHENTIFICATION SIMULÉE :
 *   Ce fichier utilise la fixture isolée `fixtures/responsive-fixtures.ts` :
 *   toutes les requêtes Supabase (`https://*.supabase.co/**`) sont interceptées
 *   et remplacées par des données fictives locales. Aucun appel réseau réel vers
 *   Supabase, aucune mutation, aucun credential réel, aucune base touchée.
 *
 *   Ces tests valident la présentation et les interactions frontend
 *   (Manager / Employé / Super Admin) sur 8 largeurs d'écran. Ils ne remplacent
 *   PAS une validation avec authentification réelle (voir rapport).
 *
 * Exécution reproductible :
 *   npm run build
 *   bash scripts/validate-responsive-tables-forms.sh
 */

const MOBILE_MAX = 430;
const CAPTURES_DIR = 'tests/e2e/captures/responsive';

type ControleResponsive = {
  docScrollWidth: number;
  bodyScrollWidth: number;
  innerWidth: number;
  overflowers: { tag: string; cls: string; text: string; left: number; right: number; overshoot: number }[];
  clips: { tag: string; cls: string; text: string; scrollWidth: number; clientWidth: number }[];
  smallTargets: { tag: string; text: string; w: number; h: number }[];
};

async function attendreContenu(page: Page, expectedText: string) {
  await page.waitForFunction(
    (txt) => (document.body?.innerText ?? '').includes(txt),
    expectedText,
    { timeout: 20_000 },
  );
  // Laisse les transitions de chargement/entrée se terminer sans `networkidle`
  // (interdit ici : requêtes Supabase interceptées et timers d'interface).
  await page.waitForTimeout(350);
}

/**
 * Contrôles structurels exécutés dans le navigateur :
 *  - aucun débordement horizontal du document ;
 *  - aucun élément du contenu principal ne dépasse le viewport hors conteneur
 *    à défilement local (tableaux dans `overflow-x-auto`) ou élément fixe/off-canvas ;
 *  - aucun texte essentiel tronqué par `overflow:hidden` / `text-overflow:ellipsis`
 *    (les descriptions d'en-tête `line-clamp-2` sont une troncature éditoriale
 *    volontaire, explicitement hors « données essentielles ») ;
 *  - sur smartphone (≤ 430 px), cibles tactiles visibles ≥ 44 × 44 px.
 */
async function controlerResponsive(page: Page): Promise<ControleResponsive> {
  return page.evaluate(
    ({ vwMaxMobile }) => {
      const vw = window.innerWidth;
      const root = document.querySelector('main') ?? document.body;

      function estDansAsideOuFixe(el: Element): boolean {
        let p: Element | null = el;
        while (p) {
          const cs = getComputedStyle(p);
          if (p.tagName === 'ASIDE' || cs.position === 'fixed') return true;
          p = p.parentElement;
        }
        return false;
      }

      function aUnAncetreDefilantHorizontal(el: Element): boolean {
        let p = el.parentElement;
        while (p && p !== document.documentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return true;
          p = p.parentElement;
        }
        return false;
      }

      const overflowers: ControleResponsive['overflowers'] = [];
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (estDansAsideOuFixe(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > vw + 1 || r.left < -1) {
          if (aUnAncetreDefilantHorizontal(el)) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none') continue;
          overflowers.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.getAttribute('class') || '').slice(0, 120),
            text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
            left: Math.round(r.left),
            right: Math.round(r.right),
            overshoot: Math.round(Math.max(r.right - vw, -r.left)),
          });
        }
      }
      overflowers.sort((a, b) => b.overshoot - a.overshoot);

      const clips: ControleResponsive['clips'] = [];
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.children.length > 0) continue;
        if (estDansAsideOuFixe(el)) continue;
        const text = (el.textContent || '').trim();
        if (!text) continue;
        const cls = el.getAttribute('class') || '';
        // Description d'en-tête limitée volontairement à 2 lignes (design).
        if (cls.includes('line-clamp-2')) continue;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const tronqueLargeur =
          el.scrollWidth > el.clientWidth + 1 &&
          (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis');
        if (tronqueLargeur) {
          clips.push({
            tag: el.tagName.toLowerCase(),
            cls: cls.slice(0, 120),
            text: text.replace(/\s+/g, ' ').slice(0, 70),
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          });
        }
      }

      const smallTargets: ControleResponsive['smallTargets'] = [];
      if (vw <= vwMaxMobile) {
        const interactifs = root.querySelectorAll(
          'button, a, input, select, textarea, [role="button"], [role="tab"]',
        );
        for (const el of Array.from(interactifs)) {
          if (estDansAsideOuFixe(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.right <= 0 || r.left >= vw) continue; // hors écran (sidebar off-canvas)
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none') continue;
          if (
            typeof el.checkVisibility === 'function' &&
            !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          ) {
            continue;
          }
          if (el.closest('[aria-hidden="true"]')) continue;
          if (r.width < 44 || r.height < 44) {
            smallTargets.push({
              tag: el.tagName.toLowerCase(),
              text: ((el.textContent || '') || el.getAttribute('aria-label') || '')
                .trim()
                .replace(/\s+/g, ' ')
                .slice(0, 50),
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        }
      }

      return {
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        innerWidth: vw,
        overflowers: overflowers.slice(0, 10),
        clips: clips.slice(0, 10),
        smallTargets: smallTargets.slice(0, 10),
      };
    },
    { vwMaxMobile: MOBILE_MAX },
  );
}

async function verifierResponsive(page: Page, width: number) {
  const rapport = await controlerResponsive(page);
  expect(
    rapport.docScrollWidth,
    `Débordement horizontal du document (${rapport.docScrollWidth}px pour ${rapport.innerWidth}px)`,
  ).toBeLessThanOrEqual(rapport.innerWidth + 1);
  expect(
    rapport.bodyScrollWidth,
    `Débordement horizontal du body (${rapport.bodyScrollWidth}px pour ${rapport.innerWidth}px)`,
  ).toBeLessThanOrEqual(rapport.innerWidth + 1);
  expect(rapport.overflowers, 'Éléments coupés hors viewport').toEqual([]);
  expect(rapport.clips, 'Textes essentiels tronqués').toEqual([]);
  if (width <= MOBILE_MAX) {
    expect(rapport.smallTargets, 'Cibles tactiles < 44px').toEqual([]);
  }
}

/**
 * Capture pleine page robuste : pour la capture uniquement, les conteneurs de
 * mise en page à hauteur d'écran et scroll interne (ex. SuperAdminShell
 * `h-screen` + `<main class="overflow-y-auto">`) sont étendus afin que TOUT le
 * contenu soit visible. Les assertions de débordement/troncature sont toujours
 * exécutées AVANT cette mise en page de capture : aucun défaut n'est masqué.
 */
async function capturerPage(page: Page, chemin: string) {
  await page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return;
    const m = main as HTMLElement;
    // Main reste dans le flux flex (largeur conservée) mais toute sa hauteur
    // est déployée : `minWidth: 0` évite que la largeur min-content d'un
    // tableau n'élargisse le conteneur une fois le scroll vertical retiré.
    m.style.overflowY = 'visible';
    m.style.height = 'auto';
    m.style.maxHeight = 'none';
    m.style.minWidth = '0';
    let p = main.parentElement;
    while (p && p !== document.body) {
      const pe = p as HTMLElement;
      const cls = typeof p.className === 'string' ? p.className : '';
      const cs = getComputedStyle(p);
      const contraint =
        /\bh-screen\b/.test(cls) ||
        /\bflex-1\b/.test(cls) ||
        cs.overflowY === 'auto' ||
        cs.overflowY === 'scroll' ||
        cs.overflowY === 'hidden';
      if (contraint) {
        pe.style.flex = 'none';
        pe.style.height = 'auto';
        pe.style.minHeight = '0';
        pe.style.maxHeight = 'none';
      }
      p = p.parentElement;
    }
  });
  await page.screenshot({ path: chemin, fullPage: true });
}

test.describe('Responsive tableaux & formulaires — 8 largeurs × rôles (auth simulée, données fictives)', () => {
  test.describe.configure({ mode: 'parallel' });
  test.setTimeout(60_000);

  for (const vp of VIEWPORTS) {
    test.describe(`${vp.name} (${vp.width}×${vp.height})`, () => {
      for (const pageDef of PAGES) {
        test(`${pageDef.role} · ${pageDef.label} — ${pageDef.path}`, async ({ page }) => {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await mockLogin(page, pageDef.role);
          await page.goto(pageDef.path);
          await expect(page).not.toHaveURL(/connexion/);

          await attendreContenu(page, pageDef.expectedText);
          await verifierResponsive(page, vp.width);

          await capturerPage(
            page,
            `${CAPTURES_DIR}/${pageDef.label}-${vp.name}.png`,
          );
        });
      }
    });
  }
});

test.describe('Formulaires & modales — comportement réel et fermeture Échap', () => {
  test.setTimeout(60_000);

  test('Manager · Stockage — les fichiers chargent réellement (pas de blocage sur « Chargement du stockage… »)', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await mockLogin(page, 'manager');
    await page.goto('/tableau-de-bord/stockage');
    await page.waitForFunction(
      () => document.body.innerText.includes('facture-test.pdf'),
      undefined,
      { timeout: 15_000 },
    );
    await expect(page.getByText('facture-test.pdf').first()).toBeVisible();
    const texte = await page.locator('body').innerText();
    expect(texte).not.toContain('Chargement du stockage…');
    const retour = page.getByRole('link', { name: /Tableau de bord/i });
    await expect(retour.first()).toBeVisible();
    const box = await retour.first().boundingBox();
    expect(box && box.height >= 44).toBe(true);
  });

  test('Manager · Stock — modale « Nouveau produit » : tient dans 360px, cibles ≥ 44px, Échap ferme', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await mockLogin(page, 'manager');
    await page.goto('/tableau-de-bord/stock');
    await attendreContenu(page, 'Filtre à huile MANN');

    await page.getByRole('button', { name: /Nouveau produit/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const mesures = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]') as HTMLElement;
      const panneau = (d.querySelector('form') ?? d.firstElementChild) as HTMLElement;
      const r = panneau.getBoundingClientRect();
      const petits: { text: string; w: number; h: number }[] = [];
      for (const el of Array.from(d.querySelectorAll('button, a, input, select, textarea'))) {
        const b = el.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        if (b.width < 44 || b.height < 44) {
          petits.push({
            text: ((el.textContent || '') || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 40),
            w: Math.round(b.width),
            h: Math.round(b.height),
          });
        }
      }
      return {
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        rect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) },
        viewport: { w: window.innerWidth, h: window.innerHeight },
        petits,
        scrollInternePossible: panneau.scrollHeight > panneau.clientHeight,
      };
    });
    expect(mesures.docScrollWidth).toBeLessThanOrEqual(mesures.innerWidth + 1);
    expect(mesures.rect.left).toBeGreaterThanOrEqual(-1);
    expect(mesures.rect.right).toBeLessThanOrEqual(mesures.viewport.w + 1);
    expect(mesures.rect.top).toBeGreaterThanOrEqual(-1);
    expect(mesures.rect.bottom).toBeLessThanOrEqual(mesures.viewport.h + 1);
    expect(mesures.petits).toEqual([]);

    await page.screenshot({ path: `${CAPTURES_DIR}/modal-stock-nouveau-produit-360.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(await page.locator('[role="dialog"]').count()).toBe(0);
  });

  test('Super Admin · Employés — cartes mobiles affichent nom complet + code + poste, modale création fermée par Échap', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await mockLogin(page, 'saas_admin');
    await page.goto('/super-admin/employes');
    await attendreContenu(page, 'Ahmed Tazi');

    const carte = page.locator('article', { hasText: 'Ahmed Tazi' }).first();
    await expect(carte).toBeVisible();
    await expect(carte).toContainText('EMP-001');
    await expect(carte).toContainText('Mécanicien');
    await verifierResponsive(page, 360);

    await page.getByRole('button', { name: /Nouvel employé/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nouvel employé' })).toBeVisible();

    const mesures = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]') as HTMLElement;
      const panneau = d.firstElementChild as HTMLElement;
      const r = panneau.getBoundingClientRect();
      const petits: { text: string; w: number; h: number }[] = [];
      for (const el of Array.from(d.querySelectorAll('button, a, input, select, textarea'))) {
        const b = el.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) continue;
        if (b.width < 44 || b.height < 44) {
          petits.push({
            text: ((el.textContent || '') || el.getAttribute('aria-label') || '').trim().slice(0, 40),
            w: Math.round(b.width),
            h: Math.round(b.height),
          });
        }
      }
      return {
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        right: Math.round(r.right),
        left: Math.round(r.left),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        vh: window.innerHeight,
        petits,
      };
    });
    expect(mesures.docScrollWidth).toBeLessThanOrEqual(mesures.innerWidth + 1);
    expect(mesures.left).toBeGreaterThanOrEqual(-1);
    expect(mesures.right).toBeLessThanOrEqual(mesures.innerWidth + 1);
    expect(mesures.top).toBeGreaterThanOrEqual(-1);
    expect(mesures.bottom).toBeLessThanOrEqual(mesures.vh + 1);
    expect(mesures.petits).toEqual([]);

    await page.screenshot({ path: `${CAPTURES_DIR}/modal-employe-nouveau-360.png` });

    // Échap ferme la modale (et non uniquement le bouton Fermer).
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(await page.locator('[role="dialog"]').count()).toBe(0);

    // Le focus/contrôle reste utilisable après fermeture.
    await expect(page.getByRole('button', { name: /Nouvel employé/i })).toBeVisible();
  });

  test('Super Admin · Intégrations — badge de statut long contenu dans 360px sans débordement', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await mockLogin(page, 'saas_admin');
    await page.goto('/super-admin/integrations');
    await attendreContenu(page, 'Configuration serveur requise');

    const badge = page.locator('span', { hasText: 'Configuration serveur requise / non constatable ici' }).filter({ visible: true }).first();
    await expect(badge).toBeVisible();
    const box = await badge.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(361);
    }
    await verifierResponsive(page, 360);
  });

  test('Super Admin · Managers — cartes mobiles non tronquées et cibles d’actions ≥ 44px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await mockLogin(page, 'saas_admin');
    await page.goto('/super-admin/managers');
    await attendreContenu(page, 'Manager Test');
    await verifierResponsive(page, 360);
  });

  test('Employé · Nouvelle intervention — formulaire dans 360px sans troncature ni cible < 44px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await mockLogin(page, 'employee');
    await page.goto('/employe/interventions/nouvelle/');
    await attendreContenu(page, 'Fiche de prise en charge structurée');
    await verifierResponsive(page, 360);

    const retour = page.getByRole('link', { name: /Mes interventions/i }).first();
    await expect(retour).toBeVisible();
    const box = await retour.boundingBox();
    expect(box && box.height >= 44).toBe(true);
  });
});

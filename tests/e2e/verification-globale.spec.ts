import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mockLogin } from './fixtures/responsive-fixtures';
import { GLOBAL_ROUTES, GLOBAL_WIDTHS, ROLE_DIR, routesParRole, type GlobalRoute } from './fixtures/global-routes';

/**
 * Vérification globale premium — Manager / Employé / Super Admin.
 *
 * AUTHENTIFICATION SIMULÉE : toutes les requêtes Supabase sont interceptées
 * par la fixture locale (`fixtures/responsive-fixtures.ts`). Aucun appel réel
 * vers Supabase, aucune donnée réelle, aucune mutation. Ces tests vérifient le
 * rendu et les interactions frontend ; ils ne remplacent pas une validation
 * avec authentification réelle (voir rapport).
 */

const CAPTURES = 'tests/e2e/captures/verification-globale';

type Controle = {
  docScrollWidth: number;
  bodyScrollWidth: number;
  innerWidth: number;
  overflowers: { tag: string; cls: string; text: string; left: number; right: number; overshoot: number }[];
  clips: { tag: string; cls: string; text: string; scrollWidth: number; clientWidth: number }[];
  champs: { tag: string; label: string; width: number; height: number; fontSize: number; maxWidth: string; probleme: string }[];
  nav: { label: string; width: number; height: number; probleme: string }[];
  smallTargets: { tag: string; text: string; w: number; h: number }[];
};

async function controlerGlobal(page: Page, mobile: boolean): Promise<Controle> {
  return page.evaluate(
    ({ isMobile }) => {
      const vw = window.innerWidth;
      const root = document.querySelector('main') ?? document.body;

      const dansAsideOuFixe = (el: Element): boolean => {
        let p: Element | null = el;
        while (p) {
          const cs = getComputedStyle(p);
          if (p.tagName === 'ASIDE' || cs.position === 'fixed') return true;
          p = p.parentElement;
        }
        return false;
      };
      const ancetreScrollH = (el: Element): boolean => {
        let p = el.parentElement;
        while (p && p !== document.documentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return true;
          p = p.parentElement;
        }
        return false;
      };
      const visible = (el: Element): boolean => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') return false;
        if (typeof (el as HTMLElement).checkVisibility === 'function') {
          if (!(el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
        }
        return true;
      };

      const overflowers: Controle['overflowers'] = [];
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (dansAsideOuFixe(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > vw + 1 || r.left < -1) {
          if (ancetreScrollH(el)) continue;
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

      const clips: Controle['clips'] = [];
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.children.length > 0) continue;
        if (dansAsideOuFixe(el)) continue;
        if (el.closest('.combo-panneau, label')) continue;
        if (el.closest('button, a, .ad-nav-btn') && !el.classList.contains('ad-nav-btn-label')) continue;
        const text = (el.textContent || '').trim();
        if (!text) continue;
        const cls = el.getAttribute('class') || '';
        if (cls.includes('line-clamp-2')) continue;
        if (!visible(el)) continue;
        const cs = getComputedStyle(el);
        const tronque =
          el.scrollWidth > el.clientWidth + 1 &&
          (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis');
        if (tronque) {
          clips.push({
            tag: el.tagName.toLowerCase(),
            cls: cls.slice(0, 120),
            text: text.replace(/\s+/g, ' ').slice(0, 70),
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          });
        }
      }

      const champs: Controle['champs'] = [];
      const champsEls = Array.from(
        root.querySelectorAll('input, select, textarea'),
      ).filter((el) => {
        const input = el as HTMLInputElement;
        if (input.type === 'hidden' || input.type === 'checkbox' || input.type === 'radio' || input.type === 'file') return false;
        if (el.closest('.combo-panneau')) return false;
        if (dansAsideOuFixe(el)) return false;
        return visible(el);
      });
      for (const el of champsEls) {
        const input = el as HTMLInputElement;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const cls = el.getAttribute('class') || '';
        const nom = `${input.name || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
        const exceptionLarge =
          el.tagName === 'TEXTAREA' ||
          input.type === 'email' ||
          /\b(champ--long|input-premium-large|iv-input--long)\b/.test(cls) ||
          /adresse|address|description|commentaire|motif|note|message|email/.test(nom);
        const exceptionLargeur = exceptionLarge || input.type === 'range' || input.type === 'color';
        if (!exceptionLargeur && r.width > 152) {
          champs.push({
            tag: el.tagName.toLowerCase(),
            label: (input.name || el.getAttribute('aria-label') || el.getAttribute('placeholder') || cls).slice(0, 50),
            width: Math.round(r.width * 10) / 10,
            height: Math.round(r.height * 10) / 10,
            fontSize: parseFloat(cs.fontSize),
            maxWidth: cs.maxWidth,
            probleme: 'largeur > 151px',
          });
        }
        if (r.height < 43.5) {
          champs.push({
            tag: el.tagName.toLowerCase(),
            label: (input.name || el.getAttribute('aria-label') || el.getAttribute('placeholder') || cls).slice(0, 50),
            width: Math.round(r.width * 10) / 10,
            height: Math.round(r.height * 10) / 10,
            fontSize: parseFloat(cs.fontSize),
            maxWidth: cs.maxWidth,
            probleme: 'hauteur < 44px',
          });
        }
        // Exception validée : le champ code-barres de la barre SCAN du POS
        // utilise 13 px pour rester aligné sur la maquette POS validée.
        const exceptionPoliceScanPos = el.closest('[data-testid="pos-scan-bar"]') !== null;
        if (!exceptionPoliceScanPos && parseFloat(cs.fontSize) < 13.9) {
          champs.push({
            tag: el.tagName.toLowerCase(),
            label: (input.name || el.getAttribute('aria-label') || el.getAttribute('placeholder') || cls).slice(0, 50),
            width: Math.round(r.width * 10) / 10,
            height: Math.round(r.height * 10) / 10,
            fontSize: parseFloat(cs.fontSize),
            maxWidth: cs.maxWidth,
            probleme: 'police < 14px',
          });
        }
      }

      const nav: Controle['nav'] = [];
      for (const el of Array.from(root.querySelectorAll('.ad-nav-btn'))) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        let probleme = '';
        if (r.height < 43.5 || r.height > 46) probleme = `hauteur ${Math.round(r.height)}px`;
        if (txt === 'Retour' && r.width > 121) probleme = `Retour largeur ${Math.round(r.width)}px > 120`;
        if (/Précédent/i.test(txt) && r.width > 121) probleme = `Précédent largeur ${Math.round(r.width)}px > 120`;
        if (/Accueil/i.test(txt) && r.width > 121) probleme = `Accueil largeur ${Math.round(r.width)}px > 120`;
        if (/Tableau de bord|Vue générale/i.test(txt) && r.width > 141) probleme = `Dashboard largeur ${Math.round(r.width)}px > 140`;
        if (!txt && (Math.abs(r.width - 44) > 1.5 || Math.abs(r.height - 44) > 1.5)) {
          probleme = `icône seule ${Math.round(r.width)}×${Math.round(r.height)} ≠ 44×44`;
        }
        if (!/gradient/.test(cs.backgroundImage)) probleme += ' sans dégradé';
        if (!/inset/.test(cs.boxShadow) || (cs.boxShadow.match(/rgb/g) || []).length < 2) probleme += ' ombres 3D incomplètes';
        if (probleme) nav.push({ label: txt.slice(0, 40) || el.getAttribute('aria-label') || '?', width: Math.round(r.width), height: Math.round(r.height), probleme });
      }

      const smallTargets: Controle['smallTargets'] = [];
      if (isMobile) {
        for (const el of Array.from(root.querySelectorAll('button, a, input, select, textarea, [role="button"]'))) {
          if (dansAsideOuFixe(el)) continue;
          const tag = el.tagName.toLowerCase();
          if (tag === 'input') {
            const type = (el as HTMLInputElement).type;
            if (['hidden', 'checkbox', 'radio', 'file'].includes(type)) continue;
          }
          if (tag === 'a' && !(el as HTMLElement).matches('a.ad-nav-btn, a[role="button"], a[class*="min-h-"], a[class*="h-10"], a[class*="w-10"], a[class*="btn-"]')) continue;
          if (el.closest('[aria-hidden="true"]')) continue;
          if (!visible(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.right <= 0 || r.left >= vw) continue;
          if (r.width < 43.5 || r.height < 43.5) {
            smallTargets.push({
              tag: el.tagName.toLowerCase(),
              text: ((el.textContent || '') || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 50),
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
        champs: champs.slice(0, 15),
        nav: nav.slice(0, 10),
        smallTargets: smallTargets.slice(0, 15),
      };
    },
    { isMobile: mobile },
  );
}

async function attendreRoute(page: Page, expectedText?: string) {
  if (expectedText) {
    try {
      await page.waitForFunction(
        (txt) => (document.body?.innerText ?? '').includes(txt),
        expectedText,
        { timeout: 12_000 },
      );
    } catch {
      /* signalé par l'appelant via vérification du texte */
    }
  }
  await page.waitForTimeout(250);
}

function resumeProblemes(route: string, vp: string, c: Controle, texteManquant?: string) {
  const p: string[] = [];
  if (c.docScrollWidth > c.innerWidth + 1) p.push(`overflow document ${c.docScrollWidth}>${c.innerWidth}`);
  if (c.bodyScrollWidth > c.innerWidth + 1) p.push(`overflow body ${c.bodyScrollWidth}>${c.innerWidth}`);
  if (c.overflowers.length) p.push(`hors viewport: ${JSON.stringify(c.overflowers)}`);
  if (c.clips.length) p.push(`texte tronqué: ${JSON.stringify(c.clips)}`);
  if (c.champs.length) p.push(`champs: ${JSON.stringify(c.champs)}`);
  if (c.nav.length) p.push(`navigation: ${JSON.stringify(c.nav)}`);
  if (c.smallTargets.length) p.push(`cibles <44: ${JSON.stringify(c.smallTargets)}`);
  if (texteManquant) p.push(`texte attendu absent: "${texteManquant}"`);
  return p.length ? `[${vp}] ${route} → ${p.join(' | ')}` : '';
}

test.describe('Vérification globale — toutes les routes des 3 rôles × 8 largeurs (auth simulée)', () => {
  test.describe.configure({ mode: 'parallel' });
  test.setTimeout(360_000);

  const roles = ['manager', 'employee', 'saas_admin'] as const;
  for (const role of roles) {
    for (const vp of GLOBAL_WIDTHS) {
      test(`${ROLE_DIR[role]} · ${vp.name} (${vp.width}×${vp.height}) — ${routesParRole(role).length} routes`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await mockLogin(page, role);
        const routes = routesParRole(role);
        const problemes: string[] = [];
        const mobile = vp.width <= 430;
        const captureIci = vp.name === 'mobile-390' || vp.name === 'ordinateur-1440';
        const dossier = `${CAPTURES}/${ROLE_DIR[role]}`;
        if (captureIci) mkdirSync(dossier, { recursive: true });

        for (const route of routes) {
          try {
            await page.goto(route.path, { waitUntil: 'domcontentloaded' });
            await attendreRoute(page, route.expectedText);
            if (/\/connexion/.test(page.url())) {
              problemes.push(`[${vp.name}] ${route.label} → redirigé vers ${page.url()}`);
              continue;
            }
            const manquant = route.expectedText
              ? await page.evaluate((txt) => !(document.body?.innerText ?? '').includes(txt), route.expectedText)
              : false;
            const c = await controlerGlobal(page, mobile);
            const msg = resumeProblemes(route.label, vp.name, c, manquant ? route.expectedText : undefined);
            if (msg) problemes.push(msg);
            if (captureIci) {
              await page.screenshot({ path: `${dossier}/${route.label}-${vp.name}.png`, fullPage: false });
            }
          } catch (e) {
            problemes.push(`[${vp.name}] ${route.label} → exception ${(e as Error).message.split('\n')[0]}`);
          }
        }
        expect(problemes, problemes.join('\n\n')).toEqual([]);
      });
    }
  }
});

test.describe('Vérification globale — interactions, modales, ComboBox, navigation 3D', () => {
  test.setTimeout(120_000);

  test('Manager · Stock — modale Nouveau produit : 44px, champs compacts, 3D, Échap', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockLogin(page, 'manager');
    await page.goto('/tableau-de-bord/stock/');
    await attendreRoute(page, 'Filtre à huile MANN');
    await page.getByRole('button', { name: /Nouveau produit/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const mesures = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]') as HTMLElement;
      const r = d.getBoundingClientRect();
      const fermer = d.querySelector('button[aria-label="Fermer"]') as HTMLElement | null;
      const fr = fermer?.getBoundingClientRect();
      const fcs = fermer ? getComputedStyle(fermer) : null;
      const champs = Array.from(d.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea'))
        .filter((el) => {
          const b = el.getBoundingClientRect();
          return b.width > 0 && b.height > 0;
        })
        .map((el) => {
          const b = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const cls = el.getAttribute('class') || '';
          const exception = el.tagName === 'TEXTAREA' || /champ--long|maquette-search/.test(cls) || (el as HTMLInputElement).type === 'email';
          return { w: Math.round(b.width), h: Math.round(b.height), fs: parseFloat(cs.fontSize), exception };
        });
      const boutons = Array.from(d.querySelectorAll('button, a')).filter((el) => {
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.height > 0;
      }).map((el) => {
        const b = el.getBoundingClientRect();
        return { txt: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(b.width), h: Math.round(b.height) };
      }).filter((b) => b.w < 44 || b.h < 44);
      return {
        left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight,
        docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        fermer: fr ? { w: Math.round(fr.width), h: Math.round(fr.height), bg: fcs?.backgroundImage ?? '', shadow: fcs?.boxShadow ?? '' } : null,
        champs,
        boutons,
      };
    });
    expect(mesures.docOverflow).toBe(false);
    expect(mesures.left).toBeGreaterThanOrEqual(-1);
    expect(mesures.right).toBeLessThanOrEqual(mesures.vw + 1);
    expect(mesures.top).toBeGreaterThanOrEqual(-1);
    expect(mesures.bottom).toBeLessThanOrEqual(mesures.vh + 1);
    expect(mesures.fermer).not.toBeNull();
    expect(mesures.fermer!.w).toBeGreaterThanOrEqual(44);
    expect(mesures.fermer!.h).toBeGreaterThanOrEqual(44);
    expect(mesures.fermer!.bg).toContain('gradient');
    expect(mesures.fermer!.shadow).toContain('inset');
    expect(mesures.champs.filter((c) => !c.exception && c.w > 152)).toEqual([]);
    expect(mesures.champs.filter((c) => c.h < 44)).toEqual([]);
    expect(mesures.champs.filter((c) => c.fs < 14)).toEqual([]);
    expect(mesures.boutons).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('Manager · Véhicules — ComboBox fermée ≤151px, liste ouverte lisible, clavier + Échap', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockLogin(page, 'manager');
    await page.goto('/tableau-de-bord/vehicules/');
    await attendreRoute(page, '12345-A-1');
    await page.getByRole('button', { name: /Nouveau véhicule/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const combo = dialog.locator('button.select-premium-compact').first();
    await expect(combo).toBeVisible();
    const ferme = await combo.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { w: r.width, h: r.height, fs: parseFloat(cs.fontSize), bg: cs.backgroundImage, radius: cs.borderRadius };
    });
    expect(ferme.w).toBeLessThanOrEqual(151.5);
    expect(ferme.h).toBeGreaterThanOrEqual(44);
    expect(ferme.fs).toBeGreaterThanOrEqual(15);
    await combo.click();
    await expect(dialog.locator('.combo-panneau')).toBeVisible();
    const ouvert = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]') as HTMLElement;
      const p = d.querySelector('.combo-panneau') as HTMLElement;
      const r = p.getBoundingClientRect();
      const items = Array.from(p.querySelectorAll('[role="option"] button')).map((b) => {
        const br = b.getBoundingClientRect();
        return { w: Math.round(br.width), h: Math.round(br.height) };
      });
      const liste = p.querySelector('.combo-liste') as HTMLElement;
      return {
        left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight,
        w: r.width,
        items,
        scrollPossible: liste.scrollHeight >= liste.clientHeight,
        docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    expect(ouvert.left).toBeGreaterThanOrEqual(-1);
    expect(ouvert.right).toBeLessThanOrEqual(ouvert.vw + 1);
    expect(ouvert.top).toBeGreaterThanOrEqual(-1);
    expect(ouvert.bottom).toBeLessThanOrEqual(ouvert.vh + 1);
    expect(ouvert.w).toBeGreaterThan(151);
    expect(ouvert.w).toBeLessThanOrEqual(360);
    expect(ouvert.docOverflow).toBe(false);
    expect(ouvert.items.length).toBeGreaterThan(0);
    expect(ouvert.items.filter((i) => i.h < 44)).toEqual([]);
    const recherche = dialog.locator('.combo-panneau input[type="search"]');
    await recherche.fill('Youssef');
    const options = dialog.locator('.combo-panneau [role="option"]');
    await expect(options.first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(dialog.locator('.combo-panneau')).not.toBeVisible();
    await expect(combo).toContainText('Youssef El Amrani');
    // Réouverture puis Échap : la liste se ferme et la valeur reste.
    await combo.click();
    await expect(dialog.locator('.combo-panneau')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog.locator('.combo-panneau')).not.toBeVisible();
    await expect(combo).toContainText('Youssef El Amrani');
    await expect(dialog).toBeVisible();
  });

  test('Super Admin · Managers — bouton Options 44×44, menu non coupé, Échap + focus restitué', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockLogin(page, 'saas_admin');
    await page.goto('/super-admin/managers/');
    await attendreRoute(page, 'Manager Test');
    const declencheur = page.getByRole('button', { name: /Actions pour Manager Test/i }).first();
    await expect(declencheur).toBeVisible();
    const box = await declencheur.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await declencheur.click();
    const menu = page.getByRole('menu').first();
    await expect(menu).toBeVisible();
    const mesure = await menu.evaluate((m) => {
      const r = m.getBoundingClientRect();
      const items = Array.from(m.querySelectorAll('[role="menuitem"]')).map((b) => {
        const br = b.getBoundingClientRect();
        return { h: Math.round(br.height), w: Math.round(br.width) };
      });
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight, items };
    });
    expect(mesure.left).toBeGreaterThanOrEqual(0);
    expect(mesure.right).toBeLessThanOrEqual(mesure.vw + 1);
    expect(mesure.top).toBeGreaterThanOrEqual(0);
    expect(mesure.bottom).toBeLessThanOrEqual(mesure.vh + 1);
    expect(mesure.items.every((i) => i.h >= 44)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).not.toBeVisible();
    const focusSurDeclencheur = await page.evaluate(() => {
      const el = document.activeElement;
      return !!el && /Actions pour Manager Test/i.test(el.getAttribute('aria-label') || '');
    });
    expect(focusSurDeclencheur).toBe(true);
  });

  test('Focus clavier visible sur les boutons de navigation 3D', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockLogin(page, 'manager');
    await page.goto('/tableau-de-bord/stock/');
    await attendreRoute(page, 'Filtre à huile MANN');
    const retour = page.getByRole('button', { name: /Retour à la page précédente/i });
    await expect(retour).toBeVisible();
    const avant = await retour.evaluate((el) => getComputedStyle(el).boxShadow);
    await retour.focus();
    const apres = await retour.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(apres).not.toBe(avant);
    expect(apres).toContain('inset');
  });

  test('Champs standard ≤151px et liste déroulante native 44px (Manager · Clients)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await mockLogin(page, 'manager');
    await page.goto('/tableau-de-bord/clients/');
    await attendreRoute(page, 'Youssef El Amrani');
    const c = await controlerGlobal(page, true);
    expect(c.docScrollWidth).toBeLessThanOrEqual(c.innerWidth + 1);
    expect(c.champs).toEqual([]);
    expect(c.nav).toEqual([]);
  });
});

test.describe('Vérification globale — zoom 125 % (proxy viewport) et orientation paysage', () => {
  test.setTimeout(120_000);

  async function verifierSelection(page: Page, role: 'manager' | 'employee' | 'saas_admin', largeur: number, hauteur: number, labels: string[], mobile: boolean) {
    await page.setViewportSize({ width: largeur, height: hauteur });
    await mockLogin(page, role);
    const problemes: string[] = [];
    for (const label of labels) {
      const route = GLOBAL_ROUTES.find((r: GlobalRoute) => r.label === label);
      if (!route) throw new Error(`Route inconnue: ${label}`);
      await page.goto(route.path, { waitUntil: 'domcontentloaded' });
      await attendreRoute(page, route.expectedText);
      const manquant = route.expectedText
        ? await page.evaluate((txt) => !(document.body?.innerText ?? '').includes(txt), route.expectedText)
        : false;
      const c = await controlerGlobal(page, mobile);
      const msg = resumeProblemes(`${label}@${largeur}x${hauteur}`, 'zoom/paysage', c, manquant ? route.expectedText : undefined);
      if (msg) problemes.push(msg);
    }
    expect(problemes, problemes.join('\n\n')).toEqual([]);
  }

  test('Manager · zoom 125 % simulé (1440×900 → 1152×720)', async ({ page }) => {
    await verifierSelection(page, 'manager', 1152, 720, [
      'manager-dashboard', 'manager-stock', 'manager-rapports', 'manager-clients',
      'manager-point-de-vente', 'manager-compte',
    ], false);
  });

  test('Manager · zoom 125 % simulé mobile (390×844 → 312×675)', async ({ page }) => {
    await verifierSelection(page, 'manager', 312, 675, ['manager-dashboard', 'manager-stock', 'manager-clients'], true);
  });

  test('Manager · paysage mobile (844×390)', async ({ page }) => {
    await verifierSelection(page, 'manager', 844, 390, ['manager-stock', 'manager-point-de-vente', 'manager-clients'], true);
  });

  test('Employé · zoom 125 % et paysage', async ({ page }) => {
    await verifierSelection(page, 'employee', 312, 675, ['employe-accueil', 'employe-nouvelle-intervention'], true);
    await verifierSelection(page, 'employee', 844, 390, ['employe-interventions', 'employe-nouvelle-intervention'], true);
  });

  test('Super Admin · zoom 125 % et paysage', async ({ page }) => {
    await verifierSelection(page, 'saas_admin', 1152, 720, ['sa-dashboard', 'sa-managers', 'sa-abonnements'], false);
    await verifierSelection(page, 'saas_admin', 844, 390, ['sa-dashboard', 'sa-managers'], true);
  });
});

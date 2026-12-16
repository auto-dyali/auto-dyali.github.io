import { test, expect, type Page } from '@playwright/test';

const EMAIL = process.env.E2E_MANAGER_EMAIL || '';
const PASSWORD = process.env.E2E_MANAGER_PASSWORD || '';
function hasCreds() { return Boolean(EMAIL && PASSWORD); }

async function login(page: Page) {
  await page.goto('/connexion/');
  await page.waitForLoadState('networkidle');
  await page.getByPlaceholder(/identifiant|email/i).fill(EMAIL);
  await page.getByPlaceholder(/mot de passe/i).fill(PASSWORD);
  await Promise.all([
    page.waitForURL((url: URL) => !url.pathname.startsWith('/connexion'), { timeout: 30000, waitUntil: 'commit' }),
    page.getByRole('button', { name: /se connecter/i }).click(),
  ]);
  await page.waitForLoadState('domcontentloaded');
}

for (const vp of [{name:'pc', width:1440, height:900}, {name:'tablette', width:768, height:1024}, {name:'mobile', width:390, height:844}] as const) {
  test(`Comptes utilisateurs menu 3 points visible (${vp.name})`, async ({ page }) => {
    test.skip(!hasCreds(), 'Creds manquants');
    await login(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/tableau-de-bord/comptes/');
    await page.getByRole('heading', { name: /Comptes & utilisateurs/i }).waitFor({ timeout: 15000 });
    const btns = page.getByRole('button', { name: /Actions pour/i });
    await page.waitForTimeout(2000);
    if ((await btns.count()) === 0) await btns.first().waitFor({ timeout: 10000 }).catch(()=>{});
    const total = await btns.count();
    test.skip(total === 0, 'Aucune ligne avec menu actions');

    // test first and last row (if different)
    const indexes = total > 1 ? [0, total - 1] : [0];
    for (const idx of indexes) {
      const btn = btns.nth(idx);
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      const menu = page.getByRole('menu').first();
      await expect(menu).toBeVisible({ timeout: 5000 });
      const box = await menu.boundingBox();
      const vpSize = page.viewportSize()!;
      const dbg = await page.evaluate(() => { const m=document.querySelector('[role="menu"]'); const r=m?.getBoundingClientRect(); return {innerW:window.innerWidth,clientW:document.documentElement.clientWidth,vvW:window.visualViewport?.width,style:m?.getAttribute('style'),box:r?{x:r.x,y:r.y,w:r.width,h:r.height}:null}; });
      console.log('DBG', vp.name, JSON.stringify(dbg));
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.y).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vpSize.width + 2);
      expect(box!.y + box!.height).toBeLessThanOrEqual(vpSize.height + 2);
      // hit-test: center of menu should resolve to element inside menu
      const cx = box!.x + box!.width / 2;
      const cy = box!.y + box!.height / 2;
      const hit = await page.evaluate(({cx,cy}) => {
        const el = document.elementFromPoint(cx,cy);
        return !!el && !!el.closest('[role="menu"]');
      }, {cx,cy});
      expect(hit).toBe(true);
      // Escape closes
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      // outside click closes (re-open then click outside)
      await btn.click();
      await expect(menu).toBeVisible({ timeout: 5000 });
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await expect(menu).toBeHidden();
    }
  });
}

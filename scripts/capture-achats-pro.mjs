import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'fs';

const EMAIL = process.env.E2E_MANAGER_EMAIL;
const PASSWORD = process.env.E2E_MANAGER_PASSWORD;
const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3214';
const OUT = 'test-results/achats-pro-renovation';
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = {
  ordinateur: { width: 1440, height: 900 },
  tablette: { width: 820, height: 1180 },
  smartphone: { width: 390, height: 844 },
};

async function login(page) {
  await page.goto(`${BASE}/connexion/`);
  await page.waitForLoadState('networkidle');
  await page.getByPlaceholder(/identifiant|email/i).fill(EMAIL);
  await page.getByPlaceholder(/mot de passe/i).fill(PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000, waitUntil: 'commit' }),
    page.getByRole('button', { name: /se connecter/i }).click(),
  ]);
  await page.waitForLoadState('domcontentloaded');
}

const browser = await chromium.launch();
try {
  for (const [nom, vp] of Object.entries(VIEWPORTS)) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    await login(page);

    // 1. Page principale Fournisseurs & Achats (liste + 6 boutons)
    await page.goto(`${BASE}/tableau-de-bord/fournisseurs/`);
    await page.getByRole('heading', { name: 'Fournisseurs & Achats' }).waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/${nom}-01-page-principale.png`, fullPage: false });

    // 2. Sélecteur de fournisseur (action "Nouveau bon de commande")
    const bcBtn = page.getByRole('button', { name: /Nouveau bon de commande/i }).first();
    if (await bcBtn.count()) {
      await bcBtn.click();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/${nom}-02-selecteur-fournisseur.png`, fullPage: false });
      // Fermer le sélecteur
      const closeBtn = page.locator('[role="dialog"][aria-label="Nouveau bon de commande"] button[aria-label="Fermer"]').first();
      if (await closeBtn.count()) await closeBtn.click();
      await page.waitForTimeout(400);
    }

    // 3. Fiche fournisseur (premier fournisseur) + onglets
    const row = page.locator('table tbody tr').first();
    if (await row.count()) {
      const openBtn = row.getByRole('button', { name: /Ouvrir la fiche/i }).first();
      if (await openBtn.count()) {
        await openBtn.click();
        const dialog = page.locator('[role="dialog"]', { hasText: 'Fiche fournisseur' }).first();
        await dialog.waitFor({ timeout: 10000 });
        await page.waitForTimeout(1200);
        await page.screenshot({ path: `${OUT}/${nom}-03-fiche-fournisseur.png`, fullPage: false });

        // 4. Onglet Bons de commande
        const cmdTab = dialog.getByRole('button', { name: 'Bons de commande', exact: true }).first();
        if (await cmdTab.count()) {
          await cmdTab.click();
          await page.waitForTimeout(800);
          await page.screenshot({ path: `${OUT}/${nom}-04-fiche-onglet-commandes.png`, fullPage: false });
        }
      }
    }
    await ctx.close();
    console.log(`Captures ${nom} OK`);
  }
  console.log('TOUTES_CAPTURES_OK');
} finally {
  await browser.close();
}

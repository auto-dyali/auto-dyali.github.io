import { test as base, expect, type Page } from '@playwright/test';

export type ChequesRole = 'manager' | 'caissier' | 'manager2';

type Creds = { email: string; password: string; baseURL: string };

const CLE_EMAIL: Record<ChequesRole, string> = {
  manager: 'E2E_MANAGER_EMAIL',
  caissier: 'E2E_CAISSIER_EMAIL',
  manager2: 'E2E_MANAGER2_EMAIL',
};
const CLE_PASSWORD: Record<ChequesRole, string> = {
  manager: 'E2E_MANAGER_PASSWORD',
  caissier: 'E2E_CAISSIER_PASSWORD',
  manager2: 'E2E_MANAGER2_PASSWORD',
};

function readCreds(role: ChequesRole): Creds | null {
  const baseURL = process.env.E2E_BASE_URL || process.env.PLAYWRIGHT_BASE_URL || '';
  const email = process.env[CLE_EMAIL[role]] || '';
  const password = process.env[CLE_PASSWORD[role]] || '';
  if (!baseURL || !email || !password) return null;
  return { email, password, baseURL };
}

export function hasCredsRole(role: ChequesRole): boolean {
  return readCreds(role) !== null;
}

export async function loginAs(page: Page, role: ChequesRole) {
  const creds = readCreds(role);
  if (!creds) throw new Error(`Identifiants E2E manquants pour ${role} (.env.playwright.local non configuré).`);
  await page.goto('/connexion/');
  await page.waitForLoadState('networkidle');
  await page.getByPlaceholder(/identifiant|email/i).fill(creds!.email);
  await page.getByPlaceholder(/mot de passe/i).fill(creds!.password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000, waitUntil: 'commit' }),
    page.getByRole('button', { name: /se connecter/i }).click(),
  ]);
  await page.waitForLoadState('domcontentloaded');
}

export async function gotoCheques(page: Page) {
  await page.goto('/tableau-de-bord/cheques/');
  await page.getByRole('heading', { name: 'Chèques', exact: true }).waitFor({ timeout: 15000 });
}

export async function expectNoHorizontalOverflow(page: Page) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(m.sw).toBeLessThanOrEqual(m.iw + 2);
}

export { expect };

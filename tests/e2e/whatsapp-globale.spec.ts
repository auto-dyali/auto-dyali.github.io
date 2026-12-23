import { test, expect, type Page } from '@playwright/test';
import { installSupabaseMocks, type MockRole } from './mock-supabase';

/**
 * E2E — Entrée WhatsApp GLOBALE (icône sidebar/en-tête + Centre WhatsApp).
 * Validation de la livraison ee88ad7.
 *
 * 100 % LOCAL : les requêtes Supabase sont MOCKÉES via l'infrastructure
 * existante (tests/e2e/mock-supabase.ts) — AUCUN appel réel, aucune mutation
 * distante, Staging/Production non touchés. Le rôle et le forfait sont simulés
 * (c'est la seule façon de tester les 4 rôles sans sessions réelles).
 *
 * Servir le build statique puis lancer :
 *   python3 -m http.server 3100 -d out   (d'un terminal séparé)
 *   PLAYWRIGHT_BASE_URL=http://localhost:3100 npx playwright test tests/e2e/whatsapp-globale.spec.ts
 */

const HREF_WHATSAPP = '/tableau-de-bord/whatsapp/';
const LIBELLE = /Centre WhatsApp/i;

type Options = {
  role?: MockRole;
  /** Fonctionnalité « whatsapp » activée dans le forfait (moteur de droits). */
  whatsapp?: boolean;
  /** Lignes simulées pour cheque_messages (indicateur discret). */
  messages?: { channel: string; status: string }[];
  /** Lignes simulées pour client_notifications (indicateur discret). */
  notifs?: { channel: string; is_read: boolean }[];
};

/**
 * Installe les mocks (génériques d'abord, spécifiques ensuite — les routes
 * enregistrées en dernier sont prioritaires chez Playwright), puis connecte
 * via le formulaire réel /connexion/ (même motif que mockLoginAs).
 */
async function connexionSimulee(page: Page, opts: Options = {}) {
  const role = opts.role ?? 'manager';
  await installSupabaseMocks(page, { role, loginOk: true, profileRole: role });

  // Forfait : base + fonctionnalité « whatsapp » activée ou non (moteur de
  // droits réel my_features). La base reproduit un forfait standard réel pour
  // que la navigation latérale soit representative.
  await page.route('**/rest/v1/rpc/my_features**', async (route) => {
    const base = ['dashboard', 'clients', 'vehicles', 'stock', 'pos', 'invoices', 'quotes', 'suppliers', 'reports_basic'];
    const corps = [...base, ...(opts.whatsapp ? ['whatsapp'] : [])].map((feature_key) => ({ feature_key, enabled: true }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corps) });
  });

  // Table cheque_messages (rappels WhatsAuto) — lignes simulées pour la pastille.
  await page.route('**/rest/v1/cheque_messages**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(opts.messages ?? []),
    });
  });

  // Table client_notifications — lignes simulées pour la pastille.
  await page.route('**/rest/v1/client_notifications**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(opts.notifs ?? []),
    });
  });

  await page.goto('/connexion/');
  await page.getByPlaceholder(/email/i).fill('manager@test.local');
  await page.getByPlaceholder(/mot de passe/i).fill('password123');
  await page.getByRole('button', { name: /se connecter|connexion/i }).click();
  // Attendre la fin réelle de la connexion (session enregistrée) avant de naviguer.
  await page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 20_000 });
}

const entreeSidebar = (page: Page) => page.locator('aside').getByTitle(LIBELLE).first();
const entreeEnTete = (page: Page) => page.locator('header').getByTitle(LIBELLE).first();
const pastille = (page: Page) => page.locator(`a[href="${HREF_WHATSAPP}"] span[aria-hidden="true"]`).first();

const viewports = [
  { name: 'pc', width: 1440, height: 900 },
  { name: 'tablette', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

test.describe('Entrée WhatsApp globale — Manager (forfait WhatsApp activé)', () => {
  test('pc : icône fixe en haut de la sidebar + en-tête, clic → Centre WhatsApp', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'manager', whatsapp: true });
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });
    await expect(entreeEnTete(page)).toBeVisible();
    // L'icône n'oculte aucun élément de la barre latérale : les entrées de
    // navigation de base restent présentes et visibles.
    await expect(page.locator('aside').getByText('Clients & Véhicules').first()).toBeVisible();
    await page.screenshot({ path: 'test-results/whatsapp-globale-pc-sidebar.png' });

    await entreeSidebar(page).click();
    await expect(page).toHaveURL(new RegExp(`${HREF_WHATSAPP.replace('/', '\\/')}$`));
    await expect(page.getByRole('heading', { name: 'Centre WhatsApp' })).toBeVisible();
    // Bandeau d'état HONNÊTE (aucun envoi réel confirmé dans ce scénario).
    await expect(page.getByText(/Aucun envoi WhatsApp automatique confirmé/i)).toBeVisible();
  });

  test('pc : l’icône persiste pendant la navigation entre modules', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'manager', whatsapp: true });
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });

    // Navigation par clics réels dans la barre latérale (sans rechargement complet).
    await page.locator('aside').getByRole('link', { name: 'Clients & Véhicules' }).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/clients\//);
    await expect(entreeSidebar(page)).toBeVisible();

    await page.locator('aside').getByRole('link', { name: 'Historique des ventes' }).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/historique-ventes\//);
    await expect(entreeSidebar(page)).toBeVisible();

    // Retour via l'icône globale → Centre WhatsApp.
    await entreeSidebar(page).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/whatsapp\//);
  });

  test('pc : pastille = comptage réel (2 en file + 1 échec + 1 non lue = 4), clic → détail', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, {
      role: 'manager',
      whatsapp: true,
      messages: [
        { channel: 'whatsapp', status: 'a_envoyer' },
        { channel: 'whatsapp', status: 'a_envoyer' },
        { channel: 'whatsapp', status: 'echec' },
      ],
      notifs: [{ channel: 'whatsapp', is_read: false }],
    });
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });
    // 2 (a_envoyer) + 1 (echec) + 1 (notification non lue) = 4 — « envoye » ne compte jamais.
    await expect(pastille(page)).toHaveText('4');
    await page.screenshot({ path: 'test-results/whatsapp-globale-pc-pastille.png' });

    await entreeSidebar(page).click();
    await expect(page.getByText(/4 éléments WhatsApp nécessite/i)).toBeVisible();
    await expect(page.getByText(/2 en file, 1 en échec, 1 notification non lue/)).toBeVisible();
  });

  test('pc : aucune pastille quand rien ne nécessite une attention', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'manager', whatsapp: true });
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(`a[href="${HREF_WHATSAPP}"] span[aria-hidden="true"]`)).toHaveCount(0);
  });

  test('tablette : icône accessible via l’en-tête (sans ouvrir le tiroir)', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await connexionSimulee(page, { role: 'manager', whatsapp: true });
    await expect(entreeEnTete(page)).toBeVisible({ timeout: 20_000 });
    // La sidebar desktop est masquée < lg : c'est l'en-tête qui porte l'accès.
    await expect(page.locator('aside').first()).toBeHidden();
  });

  test('mobile : icône en-tête sans masquer menus/commandes + tiroir + barre basse intacts', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await connexionSimulee(page, { role: 'manager', whatsapp: true });
    await expect(entreeEnTete(page)).toBeVisible({ timeout: 20_000 });

    // La barre de navigation mobile basse reste intacte (aucune commande masquée).
    // « Menu » : le nom accessible du bouton est « Ouvrir le menu complet »
    // (aria-label prioritaire sur le texte).
    await expect(page.getByRole('navigation', { name: 'Navigation mobile' })).toBeVisible();
    for (const lib of ['Accueil', 'Vente', 'Stock']) {
      await expect(page.getByRole('link', { name: lib, exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /Ouvrir le menu complet/ })).toBeVisible();

    // Le tiroir mobile contient aussi l'icône (partie haute).
    // exact:true — sinon ambiguïté avec « Ouvrir le menu complet » (barre basse).
    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
    const tiroir = page.getByRole('dialog', { name: 'Menu' });
    await expect(tiroir).toBeVisible();
    await expect(tiroir.getByTitle(LIBELLE).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/whatsapp-globale-mobile-tiroir.png' });

    // Clic sur l'icône du tiroir → Centre WhatsApp (le tiroir se ferme).
    await tiroir.getByTitle(LIBELLE).first().click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/whatsapp\//);
    await expect(page.getByRole('heading', { name: 'Centre WhatsApp' })).toBeVisible();
    // L'icône reste accessible dans l'en-tête après navigation (mobile).
    await expect(entreeEnTete(page)).toBeVisible();
  });
});

test.describe('Entrée WhatsApp globale — Caissier (rôles et forfait)', () => {
  test('caissier AVEC fonctionnalité whatsapp : icône visible', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'caissier' as unknown as MockRole, whatsapp: true });
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Caissier').first()).toBeVisible();
  });

  test('caissier SANS fonctionnalité whatsapp : aucune icône (droits respectés)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'caissier' as unknown as MockRole, whatsapp: false });
    // Le shell charge (session + droits) puis l'icône NE doit jamais apparaître.
    await expect(page.locator('aside').getByText('Clients & Véhicules').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTitle(LIBELLE)).toHaveCount(0);
  });
});

test.describe('Entrée WhatsApp globale — Super Admin et Employé', () => {
  test('super admin dans l’application principale : icône + lien WhatsApp Business au Centre', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'saas_admin', whatsapp: true });
    // Logique existante : /connexion redirige saas_admin vers /super-admin/.
    // On teste ici sa présence dans l'APPLICATION PRINCIPALE (shell global),
    // y compris où qu'il aille depuis l'espace Super Admin.
    await page.goto('/tableau-de-bord/');
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });

    await entreeSidebar(page).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/whatsapp\//);
    // Le lien vers l'espace Super Admin WhatsApp n'apparaît qu'aux super admins.
    await expect(page.getByRole('link', { name: /WhatsApp Business \(Super Admin\)/ })).toBeVisible();
  });

  test('manager : le lien Super Admin WhatsApp N’apparaît pas au Centre', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionSimulee(page, { role: 'manager', whatsapp: true });
    await expect(entreeSidebar(page)).toBeVisible({ timeout: 20_000 });
    await entreeSidebar(page).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/whatsapp\//);
    await expect(page.getByRole('link', { name: /WhatsApp Business \(Super Admin\)/ })).toHaveCount(0);
  });

  test('employé : redirection existante vers /employe/ et AUCUNE icône WhatsApp', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await connexionSimulee(page, { role: 'employee', whatsapp: true });
    // La garde de rôle existante redirige l'Employé hors du tableau de bord.
    await expect(page).toHaveURL(/\/employe\//, { timeout: 20_000 });
    await expect(page.getByTitle(LIBELLE)).toHaveCount(0);
  });
});

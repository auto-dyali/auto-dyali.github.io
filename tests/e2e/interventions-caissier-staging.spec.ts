import { test, expect, type Page } from '@playwright/test';

/**
 * Chantier 2 — Parcours RÉEL Staging avec un compte CAISSIER dédié.
 *
 * Employé (E2E_TEST_*) : création fiche structurée → pièce + main-d'œuvre →
 * validation finale → transfert direct vers AUTO POS (a_encaisser).
 * Caissier (E2E_CAISSIER_*) : file « À encaisser » → ouverture AUTO POS →
 * encaissement unique → sortie de file → rechargement refusé.
 *
 * Prérequis Staging (yocufscgninxiihwiepa uniquement) :
 *  - compte caissier dédié e2e.caissier.c2@… + permission `pos` caissier
 *    (créés par supabase/staging/chantier-2/e2e-caissier-setup.sh) ;
 *  - serveur local de la build exportée (PLAYWRIGHT_BASE_URL).
 *
 * Preuves : captures dans tests/e2e/evidence/interventions-caissier/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';
const CAIS_EMAIL = process.env.E2E_CAISSIER_EMAIL ?? '';
const CAIS_PASS = process.env.E2E_CAISSIER_PASSWORD ?? '';
const PRODUCT_ID = process.env.E2E_TEST_PRODUCT_ID ?? '';

const EVIDENCE = 'tests/e2e/evidence/interventions-caissier';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

test.describe('Interventions — Employé → AUTO POS avec CAISSIER réel (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS || !CAIS_EMAIL || !CAIS_PASS,
    'Comptes E2E requis : E2E_TEST_EMAIL/PASSWORD + E2E_CAISSIER_EMAIL/PASSWORD (.env.playwright.local)');

  test('Employé crée et transfère → caissier encaisse dans AUTO POS (1 vente, 1 MO, sans doublon)', async ({ page, browser }) => {
    test.setTimeout(420_000);
    page.on('dialog', (d) => { void d.accept(); });
    const RUN = Date.now().toString().slice(-6);
    const MOTIF = `Motif Caissier ${RUN}`;
    const MO = `Main-d'œuvre E2E Caissier ${RUN}`;

    // ---------- EMPLOYÉ : connexion + création ----------
    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/');
    await page.locator('header').getByRole('link', { name: /nouvelle intervention/i }).click();
    await page.getByRole('heading', { name: /nouvelle intervention/i }).waitFor({ timeout: 30_000 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);
    await page.getByLabel(/Kilométrage actuel/i).fill('121000');
    await page.getByRole('button', { name: /créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card, 'fiche créée et visible au tableau de bord').toBeVisible({ timeout: 30_000 });
    await expect(card, 'fiche en attente, pas encore en caisse').toContainText('En attente');
    const ref = (await card.locator('.iv-ref').innerText()).trim();
    expect(ref).toMatch(/INT-\d{8}-\d{2}/);
    const href = await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).getAttribute('href');
    const ivId = new URL(href!, page.url()).searchParams.get('id')!;
    expect(ivId, 'id intervention').toBeTruthy();

    // ---------- EMPLOYÉ : chrono, pièce, main-d'œuvre, validation ----------
    await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 60_000 });
    await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled({ timeout: 30_000 });

    const productSelect = page.getByLabel(/Produit catalogue/i);
    await expect(productSelect).toBeEnabled({ timeout: 30_000 });
    if (PRODUCT_ID) await productSelect.selectOption(PRODUCT_ID);
    // Repli : produit de test EN STOCK du jeu de données Staging
    // (TEST_ACHAT2_E2E249215, établissement c4d48b05) — évite un produit
    // épuisé par des encaissements de tests légitimes.
    else await productSelect.selectOption('9c2116aa-1459-440b-bc5f-d3a7dd3d834e');
    await page.getByRole('button', { name: /ajouter pièce/i }).click();
    await expect(page.getByText(/Pièce · Qté 1/).first()).toBeVisible({ timeout: 30_000 });

    await page.getByPlaceholder(/libellé/i).fill(MO);
    await page.getByPlaceholder(/montant dh/i).fill('150');
    await page.getByRole('button', { name: /enregistrer mo/i }).click();
    await expect(page.getByText(new RegExp(RUN)).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/150\.00 DH/).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /valider et terminer l'intervention/i }).click();
    const confirm = page.getByRole('dialog', { name: /confirmation de validation finale/i });
    await expect(confirm).toBeVisible({ timeout: 20_000 });
    await expect(confirm).toContainText(ref);
    await confirm.getByRole('button', { name: /confirmer la validation et le transfert/i }).click();
    await expect(page.getByText(/Transférée à AUTO POS/i).first(), 'transfert direct vers AUTO POS').toBeVisible({ timeout: 60_000 });

    // ---------- CAISSIER : connexion réelle + file à encaisser ----------
    const caisCtx = await browser.newContext();
    const caisPage = await caisCtx.newPage();
    caisPage.on('dialog', (d) => { void d.accept(); });
    await login(caisPage, CAIS_EMAIL, CAIS_PASS);
    await caisPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(caisPage.getByRole('heading', { name: /interventions à encaisser/i })).toBeVisible({ timeout: 30_000 });
    const row = caisPage.locator('div', { hasText: ref }).filter({ has: caisPage.getByRole('button', { name: /ouvrir dans auto pos/i }) }).last();
    await expect(caisPage.getByText(ref).first(), 'fiche visible par le caissier').toBeVisible({ timeout: 30_000 });
    await expect(caisPage.getByText(/150\.00 DH/).first(), 'total transmis au caissier').toBeVisible({ timeout: 15_000 });

    // Responsive : file caisse sur desktop / tablette / mobile.
    await caisPage.setViewportSize({ width: 1280, height: 720 });
    await caisPage.screenshot({ path: `${EVIDENCE}/01-file-caisse-desktop.png`, fullPage: true });
    await caisPage.setViewportSize({ width: 820, height: 1180 });
    await caisPage.screenshot({ path: `${EVIDENCE}/02-file-caisse-tablette.png`, fullPage: true });
    await caisPage.setViewportSize({ width: 390, height: 844 });
    await caisPage.screenshot({ path: `${EVIDENCE}/03-file-caisse-mobile.png`, fullPage: true });
    await expect(caisPage.getByRole('button', { name: /ouvrir dans auto pos/i }).first()).toBeVisible();
    await caisPage.setViewportSize({ width: 1280, height: 720 });

    // ---------- CAISSIER : ouverture AUTO POS + encaissement unique ----------
    await caisPage.getByRole('button', { name: /ouvrir dans auto pos/i }).first().click();
    await caisPage.waitForURL(/\/tableau-de-bord\/point-de-vente/, { timeout: 120_000 });
    await expect(caisPage.getByText(/intervention à encaisser/i).first(), 'bandeau intervention dans AUTO POS').toBeVisible({ timeout: 120_000 });
    await expect(caisPage.getByText(ref).first(), 'référence dans le bandeau AUTO POS').toBeVisible({ timeout: 30_000 });
    await expect(caisPage.getByText(MO).first(), 'ligne MO transférée distincte').toBeVisible({ timeout: 30_000 });
    await expect(caisPage.getByText(MO), 'une seule ligne MO transférée').toHaveCount(1);

    // Responsive AUTO POS (avant paiement).
    await caisPage.screenshot({ path: `${EVIDENCE}/04-auto-pos-desktop.png`, fullPage: true });
    await caisPage.setViewportSize({ width: 820, height: 1180 });
    await caisPage.screenshot({ path: `${EVIDENCE}/05-auto-pos-tablette.png`, fullPage: true });
    await caisPage.setViewportSize({ width: 390, height: 844 });
    await caisPage.screenshot({ path: `${EVIDENCE}/06-auto-pos-mobile.png`, fullPage: true });
    await caisPage.setViewportSize({ width: 1280, height: 720 });

    // Mise à jour MO manuelle POS (fonctionnalité existante) sans doublon.
    await caisPage.getByRole('button', { name: '150', exact: true }).click();
    await expect(caisPage.getByText(/mise à jour/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(caisPage.getByText(/150,00 MAD/).first(), 'total inchangé : aucun doublon de MO').toBeVisible({ timeout: 15_000 });

    await caisPage.getByRole('button', { name: /espèces/i }).first().click();
    const dialog = caisPage.getByRole('dialog', { name: /fenêtre de paiement/i });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: /tout le reste/i }).click();
    await expect(dialog.getByLabel('Montant du règlement')).not.toHaveValue('', { timeout: 10_000 });
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(dialog.getByLabel('Règlements ajoutés')).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: /finaliser la vente/i }).click();
    await caisPage.waitForTimeout(6_000);
    const alerts = caisPage.getByRole('alert');
    for (let i = 0; i < await alerts.count(); i++) {
      const t = (await alerts.nth(i).innerText().catch(() => '')).trim();
      if (t) throw new Error(`Encaissement caissier refusé : ${t}`);
    }

    // ---------- APRÈS ENCAISSEMENT : sortie de file + anti-doublon ----------
    await caisPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(caisPage.getByRole('heading', { name: /interventions à encaisser/i })).toBeVisible({ timeout: 30_000 });
    await expect(caisPage.getByText(ref), 'fiche sortie de la file après encaissement').toHaveCount(0, { timeout: 30_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/07-file-caisse-apres-encaissement.png`, fullPage: true });

    await caisPage.goto(`/tableau-de-bord/point-de-vente/?interventionId=${ivId}`);
    await expect(
      caisPage.getByText(/invalid_status_for_checkout|impossible de charger/i).first(),
      'rechargement de la fiche payée refusé (aucune seconde vente)',
    ).toBeVisible({ timeout: 30_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/08-protection-double-encaissement.png`, fullPage: true });

    await caisCtx.close();
  });
});

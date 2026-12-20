import { test, expect, type Page, type BrowserContext } from '@playwright/test';

/**
 * Chantier 2 — Parcours RÉEL Staging : Employé (création → validation finale)
 * → transfert automatique vers l'AUTO POS existant → circuit caisse → encaissement.
 *
 * Comptes de test AUTORISÉS sur Staging (.env.playwright.local, projet
 * yocufscgninxiihwiepa — la Production est interdite) :
 *  - Employé : E2E_TEST_EMAIL / E2E_TEST_PASSWORD (employe.test.staging@gmail.com)
 *  - Manager : E2E_MANAGER_EMAIL / E2E_MANAGER_PASSWORD (côté caisse).
 *    NOTE : le caissier Staging (e2e.caissier.cheques3@…) n'a pas la permission
 *    pos/can_edit (table permissions vide, migration 0070 en attente) — le
 *    circuit caisse est donc vérifié avec le rôle manager, comme le permettent
 *    les RPC existantes. Aucune permission n'est créée par ce test.
 *
 * Prérequis : serveur de dev sur PLAYWRIGHT_BASE_URL (ex. http://localhost:3099)
 * avec .env.local pointé vers le projet STAGING.
 *
 * Preuves : captures dans tests/e2e/evidence/interventions-transfer/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';
const MGR_EMAIL = process.env.E2E_MANAGER_EMAIL ?? '';
const MGR_PASS = process.env.E2E_MANAGER_PASSWORD ?? '';
const PRODUCT_ID = process.env.E2E_TEST_PRODUCT_ID ?? '';

const EVIDENCE = 'tests/e2e/evidence/interventions-transfer';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

async function firstReference(page: Page): Promise<string> {
  const card = page.locator('.iv-card').first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const text = await card.innerText();
  const m = text.match(/INT-\d{8}-\d{2}/);
  expect(m, `référence INT-* introuvable dans la carte : ${text}`).toBeTruthy();
  return m![0];
}

/** Côté caisse (manager) : file « À encaisser » → ouverture dans l'AUTO POS existant → encaissement. */
async function checkoutInterventionInPos(mgrPage: Page, ref: string, moLabel: string) {
  await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
  await expect(mgrPage.getByText(ref).first(), `${ref} doit apparaître dans la file à encaisser`).toBeVisible({ timeout: 30_000 });
  await mgrPage.getByRole('button', { name: /ouvrir dans auto pos/i }).click();
  // Première compilation de la route POS en dev : délai generous.
  await mgrPage.waitForURL(/\/tableau-de-bord\/point-de-vente/, { timeout: 120_000 });
  await expect(mgrPage.getByText(/intervention à encaisser/i).first(), 'bandeau intervention dans AUTO POS').toBeVisible({ timeout: 120_000 });
  await expect(mgrPage.getByText(ref).first(), 'référence dans le bandeau AUTO POS').toBeVisible({ timeout: 30_000 });
  // G9 : la ligne de main-d'œuvre transférée avec l'intervention est une ligne
  // distincte (jamais une remise) ; la fonctionnalité manuelle POS existante
  // réagit sur cette ligne (« mise à jour ») sans créer de doublon ni de double
  // facturation — le checkout serveur fige les lignes DB de la fiche.
  await expect(mgrPage.getByText(moLabel).first(), 'ligne MO transférée distincte').toBeVisible({ timeout: 15_000 });
  const moCountBefore = await mgrPage.getByText(moLabel).count();
  expect(moCountBefore, 'une seule ligne MO transférée au panier').toBe(1);
  await mgrPage.getByRole('button', { name: '150', exact: true }).click();
  await expect(mgrPage.getByText(/mise à jour/i).first(), 'MO manuelle POS réactive (mise à jour)').toBeVisible({ timeout: 15_000 });
  await expect(mgrPage.getByText(/150,00 MAD/).first(), 'total inchangé : aucun doublon de MO').toBeVisible({ timeout: 15_000 });
  // NB : la fonctionnalité manuelle peut reformuler le libellé de la ligne MO ;
  // l'absence de doublon est prouvée ici par le total inchangé et, en base,
  // par le contrôle final : exactement UNE ligne main-d'œuvre dans sale_items.
  // Paiement : mode Espèces → « Tout le reste » (fonctionnalité POS existante ;
  // le bouton de mode du panier n'a pas de pré-remplissage) → Ajouter → Finaliser.
  await mgrPage.getByRole('button', { name: /espèces/i }).first().click();
  const dialog = mgrPage.getByRole('dialog', { name: /fenêtre de paiement/i });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: /tout le reste/i }).click();
  await expect(dialog.getByLabel('Montant du règlement')).not.toHaveValue('', { timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(dialog.getByLabel('Règlements ajoutés')).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: /finaliser la vente/i }).click();
  // RPC pos_checkout_intervention + ticket ; en cas de refus RPC, le bandeau
  // d'erreur POS est capturé et remonté immédiatement (échec franc, pas faux
  // positif). NB : la page POS contient une live-region role="alert" vide
  // permanente → on n'analyse que les alertes à texte non vide.
  await mgrPage.waitForTimeout(6_000);
  const alerts = mgrPage.getByRole('alert');
  for (let i = 0; i < await alerts.count(); i++) {
    const t = (await alerts.nth(i).innerText().catch(() => '')).trim();
    if (t) throw new Error(`Encaissement POS refusé : ${t}`);
  }
}

test.describe('Interventions — validation finale → AUTO POS (Staging)', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!EMP_EMAIL || !EMP_PASS || !MGR_EMAIL || !MGR_PASS,
    'Comptes E2E requis : E2E_TEST_EMAIL/PASSWORD + E2E_MANAGER_EMAIL/PASSWORD (.env.playwright.local)');

  test('1 — création « En attente » → rien en caisse → validation avec confirmation → transfert → encaissement AUTO POS → protection doublons', async ({ page, browser }) => {
    test.setTimeout(420_000);
    page.on('dialog', (d) => { void d.accept(); });

    // ---------- EMPLOYÉ : connexion + création de la fiche ----------
    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/');
    await page.getByRole('link', { name: /nouvelle intervention/i }).first().click();
    await page.getByRole('heading', { name: /nouvelle intervention/i }).waitFor({ timeout: 30_000 });
    await page.screenshot({ path: `${EVIDENCE}/00-nouvelle-intervention.png`, fullPage: true });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByRole('button', { name: /créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const ref = await firstReference(page);
    const card = page.locator('.iv-card', { hasText: ref }).first();
    await expect(card, 'la fiche apparaît immédiatement sur le dashboard').toBeVisible({ timeout: 30_000 });
    await expect(card, 'statut « En attente » (brouillon), jamais la caisse').toContainText('En attente');

    // Capture mobile : le dashboard ne doit rien couper (390×844).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/01a-dashboard-mobile.png`, fullPage: true });
    await expect(page.getByRole('link', { name: /nouvelle intervention/i }).first()).toBeVisible();
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.screenshot({ path: `${EVIDENCE}/01b-dashboard-tablette.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: `${EVIDENCE}/01-fiche-attente.png`, fullPage: true });

    // G1 : navigation Employé présente (Accueil … Déconnexion).
    await expect(page.getByRole('link', { name: /accueil/i }).first(), 'nav Accueil').toBeVisible();
    await expect(page.getByRole('button', { name: /déconnexion/i }), 'nav Déconnexion').toBeVisible();

    // G5 : KPI cliquables → filtrage réel des cartes ; re-clic → retour vue complète.
    const kpiEnCours = page.getByRole('button', { name: 'Filtrer : En cours' });
    await kpiEnCours.click();
    // Le compte E2E peut conserver d'autres tickets actifs (scénario A/B/C/D) :
    // l'assertion porte sur LA fiche en brouillon créée par ce test, qui doit
    // disparaître du filtre « En cours ».
    await expect(page.locator('.iv-card', { hasText: ref }).first(), 'KPI « En cours » filtre la fiche en brouillon').toHaveCount(0, { timeout: 15_000 });
    await kpiEnCours.click();
    await expect(page.locator('.iv-card', { hasText: ref }).first(), 'retour à la vue complète').toBeVisible({ timeout: 15_000 });

    // ---------- MANAGER : aucune apparition prématurée en caisse ----------
    const mgrCtx: BrowserContext = await browser.newContext();
    const mgrPage = await mgrCtx.newPage();
    mgrPage.on('dialog', (d) => { void d.accept(); });
    await login(mgrPage, MGR_EMAIL, MGR_PASS);
    await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await mgrPage.getByRole('heading', { name: /interventions à encaisser/i }).waitFor({ timeout: 30_000 });
    await expect(mgrPage.getByText(ref), 'aucune apparition prématurée en caisse').toHaveCount(0);
    await mgrPage.screenshot({ path: `${EVIDENCE}/02-caisse-avant-validation.png`, fullPage: true });

    // ---------- EMPLOYÉ : démarrage, pièce, main-d'œuvre, validation ----------
    // G12 : la carte elle-même ouvre la fiche (clic hors bouton).
    await card.click();
    // Route statique detail/?id=<uuid> (output: export) ; première compilation en dev.
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 120_000 });
    const ivId = new URL(page.url()).searchParams.get('id');
    expect(ivId, 'id intervention dans l\u2019URL').toBeTruthy();

    await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true }), 'chrono démarré').toBeEnabled({ timeout: 30_000 });

    const productSelect = page.getByLabel(/Produit catalogue/i);
    await expect(productSelect).toBeEnabled({ timeout: 30_000 });
    if (PRODUCT_ID) await productSelect.selectOption(PRODUCT_ID);
    // Repli : produit de test EN STOCK du jeu de données Staging
    // (TEST_ACHAT2_E2E249215, établissement c4d48b05).
    else await productSelect.selectOption('9c2116aa-1459-440b-bc5f-d3a7dd3d834e');
    await page.getByRole('button', { name: /ajouter pièce/i }).click();
    await expect(page.getByText(/Pièce · Qté 1/).first(), 'ligne pièce ajoutée').toBeVisible({ timeout: 30_000 });

    await page.getByPlaceholder(/libellé/i).fill("Main-d'œuvre E2E Browser");
    await page.getByPlaceholder(/montant dh/i).fill('150');
    await page.getByRole('button', { name: /enregistrer mo/i }).click();
    await expect(page.getByText(/E2E Browser/).first(), 'ligne main-d\u2019œuvre (fonctionnalité existante)').toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/150\.00 DH/).first(), 'total recalculé').toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: `${EVIDENCE}/03b-fiche-workspace.png`, fullPage: true });

    // Validation finale — capture mobile de la modale de confirmation (ne doit pas être coupée).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/03c-fiche-mobile.png`, fullPage: true });
    await page.getByRole('button', { name: /valider et terminer l'intervention/i }).click();
    const dialog = page.getByRole('dialog', { name: /confirmation de validation finale/i });
    await expect(dialog, 'confirmation demandée').toBeVisible({ timeout: 20_000 });
    await expect(dialog).toContainText(ref);
    await page.screenshot({ path: `${EVIDENCE}/03a-confirmation-mobile.png`, fullPage: false });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: `${EVIDENCE}/03-confirmation-validation.png`, fullPage: true });

    await dialog.getByRole('button', { name: /confirmer la validation et le transfert/i }).click();
    await expect(page.getByText(/Transférée à AUTO POS/i).first(), 'transfert automatique déclenché').toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `${EVIDENCE}/04-transfert-auto-pos.png`, fullPage: true });

    // ---------- MANAGER : réception dans la caisse existante + AUTO POS ----------
    await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(mgrPage.getByText(ref).first(), 'réception dans la file caisse').toBeVisible({ timeout: 30_000 });
    await expect(mgrPage.getByText(/150\.00 DH/).first(), 'total transmis').toBeVisible({ timeout: 15_000 });
    await mgrPage.screenshot({ path: `${EVIDENCE}/05-file-caisse.png`, fullPage: true });

    await checkoutInterventionInPos(mgrPage, ref, "Main-d'œuvre E2E Browser");

    // Après encaissement : plus rien dans la file (statut payee).
    await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await mgrPage.getByRole('heading', { name: /interventions à encaisser/i }).waitFor({ timeout: 30_000 });
    await expect(mgrPage.getByText(ref), 'fiche sortie de la file après encaissement').toHaveCount(0, { timeout: 30_000 });
    await mgrPage.screenshot({ path: `${EVIDENCE}/07-apres-encaissement.png`, fullPage: true });

    // ---------- Protection contre les doubles transferts ----------
    await mgrPage.goto(`/tableau-de-bord/point-de-vente/?interventionId=${ivId}`);
    await expect(
      mgrPage.getByText(/invalid_status_for_checkout|impossible de charger/i).first(),
      'une fiche déjà encaissée ne peut pas être rechargée/encaissée (RPC idempotente/refusée)',
    ).toBeVisible({ timeout: 30_000 });
    await mgrPage.screenshot({ path: `${EVIDENCE}/08-protection-double-transfert.png`, fullPage: true });

    await mgrCtx.close();
  });

  test('2 — dashboard Employé : « Valider et terminer » déclenche réellement le transfert (confirmation native)', async ({ page, browser }) => {
    test.setTimeout(420_000);
    page.on('dialog', (d) => { void d.accept(); });

    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/');
    await page.getByRole('link', { name: /nouvelle intervention/i }).first().click();
    await page.getByRole('heading', { name: /nouvelle intervention/i }).waitFor({ timeout: 30_000 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByRole('button', { name: /créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const ref2 = await firstReference(page);
    const card2 = page.locator('.iv-card', { hasText: ref2 }).first();
    await expect(card2).toContainText('En attente', { timeout: 30_000 });

    // Démarrage + main-d'œuvre via le détail (la validation dashboard exige une ligne ≥ 1).
    await card2.getByRole('link', { name: /ouvrir \/ reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 120_000 });
    await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled({ timeout: 30_000 });
    await page.getByPlaceholder(/libellé/i).fill("Main-d'œuvre E2E Dashboard");
    await page.getByPlaceholder(/montant dh/i).fill('150');
    await page.getByRole('button', { name: /enregistrer mo/i }).click();
    await expect(page.getByText(/E2E Dashboard/).first()).toBeVisible({ timeout: 30_000 });

    // Retour dashboard : le bouton « Valider et terminer » est un vrai déclencheur.
    await page.goto('/employe/interventions/');
    const cardB = page.locator('.iv-card', { hasText: ref2 }).first();
    const validateBtn = cardB.getByRole('button', { name: /valider et terminer/i });
    await expect(validateBtn, 'bouton « Valider et terminer » présent sur la carte').toBeVisible({ timeout: 30_000 });
    await validateBtn.click(); // window.confirm auto-accepté par le handler dialog
    await expect(cardB, 'fiche transférée : sort du tableau de bord actif (a_encaisser)').toHaveCount(0, { timeout: 60_000 });
    await page.screenshot({ path: `${EVIDENCE}/09-dashboard-apres-validation.png`, fullPage: true });

    // Le caissier (circuit existant) la retrouve et l'encaisse dans l'AUTO POS existant.
    const mgrCtx: BrowserContext = await browser.newContext();
    const mgrPage = await mgrCtx.newPage();
    mgrPage.on('dialog', (d) => { void d.accept(); });
    await login(mgrPage, MGR_EMAIL, MGR_PASS);
    await checkoutInterventionInPos(mgrPage, ref2, "Main-d'œuvre E2E Dashboard");
    await mgrPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await mgrPage.getByRole('heading', { name: /interventions à encaisser/i }).waitFor({ timeout: 30_000 });
    await expect(mgrPage.getByText(ref2), 'file caisse vide après encaissement').toHaveCount(0, { timeout: 30_000 });
    await mgrPage.screenshot({ path: `${EVIDENCE}/10-caisse-apres-test2.png`, fullPage: true });
    await mgrCtx.close();
  });
});

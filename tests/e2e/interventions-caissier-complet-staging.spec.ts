import { test, expect, type Page, type BrowserContext } from '@playwright/test';

/**
 * Chantier 2 — Parcours COMPLET Caissier sur STAGING (données de test uniquement).
 *
 * Couvre les 10 exigences de la mission « Compte Caissier : Staging → Tests » :
 *  1 connexion caissier ; 2 accès AUTO POS ; 3 réception de l'intervention
 *  transférée par l'employé ; 4 affichage client + véhicule + pièce + MO ;
 *  5 encaissement complet ; 6 espèces/chèque/avoir selon les règles (refus
 *  incomplet ici, modes acceptés couverts par le script transactionnel) ;
 *  7 refus des paiements incomplets (partiel espèces, chèque en_attente) ;
 *  8 mise à jour des statuts (file → sortie après encaissement) ;
 *  9 protection doubles ventes / doubles mouvements de stock (idempotence RPC) ;
 * 10 rechargement de la page refusé après encaissement.
 *
 * Prérequis Staging (yocufscgninxiihwiepa) : comptes E2E_TEST_* /
 * E2E_CAISSIER_* (.env.playwright.local), 0072 appliquée sur Staging,
 * véhicule de test présent sur l'établissement c4d48b05.
 * Preuves : tests/e2e/evidence/interventions-caissier-complet/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';
const CAIS_EMAIL = process.env.E2E_CAISSIER_EMAIL ?? '';
const CAIS_PASS = process.env.E2E_CAISSIER_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/interventions-caissier-complet';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

async function firstAlertText(page: Page): Promise<string> {
  const alerts = page.getByRole('alert');
  for (let i = 0; i < await alerts.count(); i++) {
    const t = (await alerts.nth(i).innerText().catch(() => '')).trim();
    if (t) return t;
  }
  return '';
}

test.describe('Interventions — Caissier complet (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS || !CAIS_EMAIL || !CAIS_PASS,
    'Comptes E2E requis : E2E_TEST_* + E2E_CAISSIER_* (.env.playwright.local)');

  test('employé transfère → caissier : affichage complet, refus incomplet, encaissement, idempotence', async ({ page, browser }) => {
    test.setTimeout(420_000);
    page.on('dialog', (d) => { void d.accept(); });
    const RUN = Date.now().toString().slice(-6);
    const MOTIF = `Motif Caissier Complet ${RUN}`;
    const MO = `Main-d'œuvre E2E Complet ${RUN}`;

    // ---------- EMPLOYÉ : création + client/véhicule + pièces + MO + transfert ----------
    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/nouvelle/');
    await page.getByRole('heading', { name: /nouvelle intervention/i }).waitFor({ timeout: 30_000 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);
    await page.getByLabel(/Kilométrage actuel/i).fill('121500');
    await page.getByRole('button', { name: /créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    const ref = (await card.locator('.iv-ref').innerText()).trim();
    expect(ref).toMatch(/INT-\d{8}-\d{2}/);
    await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 60_000 });
    const ivId = new URL(page.url()).searchParams.get('id');
    expect(ivId, 'id intervention').toBeTruthy();

    // Client + véhicule réels de l'établissement de test.
    // (label implicite : le nom accessible du combobox est « Client »/« Véhicule ».)
    await page.getByRole('combobox', { name: 'Client', exact: true }).selectOption({ index: 1 });
    const vehicule = page.getByRole('combobox', { name: 'Véhicule', exact: true });
    await expect.poll(async () => vehicule.locator('option').count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    await vehicule.selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();

    await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled({ timeout: 30_000 });

    const productSelect = page.getByLabel(/Produit catalogue/i);
    await expect(productSelect).toBeEnabled({ timeout: 30_000 });
    // Produit de test EN STOCK de l'établissement c4d48b05 (le premier du
    // catalogue peut être épuisé par des encaissements de tests légitimes) :
    // TEST_ACHAT2_E2E249215 — identifiant stable du jeu de données Staging.
    await productSelect.selectOption('9c2116aa-1459-440b-bc5f-d3a7dd3d834e');
    await page.getByRole('button', { name: /ajouter pièce/i }).click();
    await expect(page.getByText(/Pièce · Qté 1/).first()).toBeVisible({ timeout: 15_000 });

    await page.getByPlaceholder(/libellé/i).fill(MO);
    await page.getByPlaceholder(/montant dh/i).fill('150');
    await page.getByRole('button', { name: /enregistrer mo/i }).click();
    await expect(page.getByText(new RegExp(RUN)).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /valider et terminer l'intervention/i }).click();
    const confirm = page.getByRole('dialog', { name: /confirmation de validation finale/i });
    await expect(confirm).toBeVisible({ timeout: 20_000 });
    await confirm.getByRole('button', { name: /confirmer la validation et le transfert/i }).click();
    await expect(page.getByText(/Transférée à AUTO POS/i).first()).toBeVisible({ timeout: 60_000 });

    // ---------- CAISSIER : file → AUTO POS → affichage complet ----------
    const caisCtx: BrowserContext = await browser.newContext();
    const caisPage = await caisCtx.newPage();
    caisPage.setDefaultTimeout(20_000); // échec franc et localisé plutôt qu'un hang
    caisPage.on('dialog', (d) => { void d.accept(); });
    await login(caisPage, CAIS_EMAIL, CAIS_PASS);
    await caisPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(caisPage.getByRole('heading', { name: /interventions à encaisser/i })).toBeVisible({ timeout: 30_000 });
    await expect(caisPage.getByText(ref).first(), 'fiche reçue par le caissier').toBeVisible({ timeout: 30_000 });
    await expect(caisPage.getByText(/150\.00 DH/).first(), 'total transmis').toBeVisible({ timeout: 15_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/01-file-caisse.png`, fullPage: true });

    await caisPage.getByRole('button', { name: /ouvrir dans auto pos/i }).first().click();
    await caisPage.waitForURL(/\/tableau-de-bord\/point-de-vente/, { timeout: 120_000 });
    await expect(caisPage.getByText(/intervention à encaisser/i).first()).toBeVisible({ timeout: 120_000 });
    await expect(caisPage.getByText(ref).first()).toBeVisible({ timeout: 30_000 });
    // 4 : client + véhicule + pièce + MO affichés depuis le dossier transféré.
    await expect(caisPage.getByText(/Client:\s*\S/).first(), 'client affiché').toBeVisible({ timeout: 15_000 });
    await expect(caisPage.getByText(/Véhicule:\s*\S/).first(), 'véhicule affiché').toBeVisible({ timeout: 15_000 });
    await expect(caisPage.getByText(/Renault Clio/i).first(), 'marque/modèle du véhicule').toBeVisible({ timeout: 15_000 });
    await expect(caisPage.getByText(new RegExp(RUN)).first(), 'ligne MO transférée').toBeVisible({ timeout: 15_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/02-auto-pos-affichage-complet.png`, fullPage: true });

    // 7a : paiement partiel espèces → garde UI : la validation reste bloquée
    // tant qu'un solde est dû (le serveur 0072 la refuserait de toute façon —
    // preuve transactionnelle T1 du script 0072).
    await caisPage.getByRole('button', { name: /espèces/i }).first().click();
    const dialog = caisPage.getByRole('dialog', { name: /fenêtre de paiement/i });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await dialog.getByLabel('Montant du règlement').fill('50');
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: /finaliser la vente/i }),
      'validation bloquée tant que le solde est dû',
    ).toBeDisabled({ timeout: 15_000 });
    await expect(caisPage.getByText(/Reste à payer/i).first(), 'solde dû affiché').toBeVisible({ timeout: 15_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/03-refus-paiement-partiel.png`, fullPage: true });
    await dialog.getByRole('button', { name: 'Retirer ce règlement' }).first().click();
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();

    // 7b : chèque en_attente à montant complet → pas un encaissement →
    // refus serveur 0072 (intervention_payment_incomplete), fiche intacte.
    await caisPage.getByRole('button', { name: /chèque/i }).first().click();
    await dialog.getByPlaceholder('N° chèque').fill(`CHQ-E2E-${RUN}`);
    await dialog.getByPlaceholder('Banque').fill('BMCE');
    await dialog.getByRole('button', { name: /tout le reste/i }).click();
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(dialog.getByRole('button', { name: /finaliser la vente/i })).toBeEnabled({ timeout: 15_000 });
    await dialog.getByRole('button', { name: /finaliser la vente/i }).click();
    await expect.poll(async () => (await firstAlertText(caisPage)), { timeout: 30_000 }).toMatch(/incomplet/i);
    await caisPage.screenshot({ path: `${EVIDENCE}/04-refus-cheque-en-attente.png`, fullPage: true });
    // Retirer le chèque refusé avant l'encaissement complet espèces.
    await caisPage.getByRole('button', { name: 'Retirer ce règlement' }).first().click();

    // 8 : la fiche est toujours en file après les refus.
    await caisPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(caisPage.getByText(ref).first(), 'fiche toujours en file après refus').toBeVisible({ timeout: 30_000 });

    // 5 : encaissement complet espèces.
    await caisPage.getByRole('button', { name: /ouvrir dans auto pos/i }).first().click();
    await caisPage.waitForURL(/\/tableau-de-bord\/point-de-vente/, { timeout: 120_000 });
    await caisPage.getByRole('button', { name: /espèces/i }).first().click();
    const dialog2 = caisPage.getByRole('dialog', { name: /fenêtre de paiement/i });
    await expect(dialog2).toBeVisible({ timeout: 20_000 });
    await dialog2.getByRole('button', { name: /tout le reste/i }).click();
    await dialog2.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await dialog2.getByRole('button', { name: /finaliser la vente/i }).click();
    await expect(caisPage.getByRole('dialog', { name: /Ticket de vente/i }).first(), 'ticket affiché').toBeVisible({ timeout: 60_000 });
    const alertAfter = await firstAlertText(caisPage);
    expect(alertAfter, `encaissement complet refusé : ${alertAfter}`).toBe('');
    await caisPage.screenshot({ path: `${EVIDENCE}/05-ticket-encaissement.png`, fullPage: true });

    // 8/9 : sortie de file + rechargement refusé (pas de double encaissement).
    await caisPage.goto('/tableau-de-bord/interventions/a-encaisser/');
    await expect(caisPage.getByText(ref), 'fiche sortie de la file').toHaveCount(0, { timeout: 30_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/06-file-apres-encaissement.png`, fullPage: true });

    await caisPage.goto(`/tableau-de-bord/point-de-vente/?interventionId=${ivId}`);
    await expect(
      caisPage.getByText(/invalid_status_for_checkout|impossible de charger/i).first(),
      'rechargement refusé (idempotence RPC)',
    ).toBeVisible({ timeout: 30_000 });
    await caisPage.screenshot({ path: `${EVIDENCE}/07-rechargement-refuse.png`, fullPage: true });

    await caisCtx.close();
  });
});

import { test, expect, type Page, type Route } from "@playwright/test";
import { installSupabaseMocks } from "./mock-supabase";

/**
 * E2E Chèques MEGA PRO — 100 % mocks réseau (aucune donnée réelle, aucun staging).
 * Vérifie : registre central (client + fournisseur), fiche, photo privée simulée,
 * banque historique conservée, date FR postdatée, POS (fenêtre chèque), et
 * captures aux résolutions 320 → 1920.
 */

const SHOTS = "test-results/cheques-mega-pro";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=",
  "base64",
);

const CHECK_ROWS = [
  {
    id: "chq-client-1",
    establishment_id: "est-1",
    bank: "Attijariwafa Bank",
    number: "CHQ-1001",
    holder: "Ahmed Benali",
    beneficiary: "AUTO DYALI",
    amount: 2500,
    issue_date: "2026-12-20",
    received_date: "2026-12-20",
    due_date: "2026-12-31",
    deposit_planned_date: "2027-01-02",
    deposit_actual_date: null,
    extra_delay_days: 5,
    effective_due_date: "2027-01-05",
    status: "en_attente",
    direction: "recu_client",
    series: "A1",
    image_url: null,
    photo_storage_bucket: "cheque-docs",
    photo_storage_path: "est-1/cheques/demo-client.png",
    photo_captured_at: "2026-12-20T10:00:00.000Z",
    notes: "Chèque client",
    validated_at: null,
    client_id: "cli-1",
    sale_id: "sale-1",
    created_at: "2026-12-20T10:00:00.000Z",
    clients: { id: "cli-1", full_name: "Société Atlas", phone: "+212600000000" },
    sales: { id: "sale-1", reference: "VTE-2026-001", status: "partial", total: 3000, payments: [{ method: "cheque", amount: 2500 }] },
  },
  {
    id: "chq-fourn-1",
    establishment_id: "est-1",
    bank: "BMCE",
    number: "CHQ-2002",
    holder: "AUTO DYALI",
    beneficiary: "Fournisseur Pièces SARL",
    amount: 1800,
    issue_date: "2026-12-22",
    received_date: null,
    due_date: "2026-12-29",
    deposit_planned_date: null,
    deposit_actual_date: null,
    extra_delay_days: 0,
    effective_due_date: "2026-12-29",
    status: "remis_fournisseur",
    direction: "emis_fournisseur",
    series: null,
    image_url: null,
    notes: "Paiement fournisseur",
    validated_at: null,
    client_id: null,
    sale_id: null,
    created_at: "2026-12-22T09:00:00.000Z",
    clients: null,
    sales: null,
  },
];

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });

async function installMocks(page: Page) {
  await installSupabaseMocks(page, { role: "manager", loginOk: true, profileRole: "manager" });
  await page.route("https://*.supabase.co/**", async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    // Storage privé simulé
    if (url.includes("/storage/v1/object/sign/cheque-docs/")) {
      return json(route, { signedURL: "/object/sign/mock-cheque.png?token=mock" });
    }
    if (url.includes("/storage/v1/object/sign/mock-cheque.png")) {
      return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    }
    if (url.includes("/storage/v1/object/cheque-docs/") && (method === "POST" || method === "PUT")) {
      return json(route, { Id: "obj-mock", Key: "est-1/cheques/mock.png" });
    }
    if (url.includes("/storage/v1/object/cheque-docs") && method === "DELETE") {
      return json(route, []);
    }
    if (url.includes("/storage/v1/object/")) {
      return json(route, {});
    }

    if (url.includes("/rest/v1/rpc/my_features")) {
      return json(route, [
        { feature_key: "cheques", enabled: true },
        { feature_key: "pos", enabled: true },
        { feature_key: "suppliers", enabled: true },
      ]);
    }
    if (url.includes("/rest/v1/rpc/my_plan")) return json(route, "gold");
    if (url.includes("/rest/v1/rpc/get_my_security_state")) {
      return json(route, { is_active: true, must_change_password: false, establishment_is_active: true, establishment_suspended_at: null });
    }
    if (url.includes("/rest/v1/rpc/get_theme_settings")) return json(route, {});
    if (url.includes("/rest/v1/rpc/cheques_echeances_proches")) return json(route, []);
    if (url.includes("/rest/v1/rpc/cheques_confirmer_encaissement")) return json(route, { ok: true });
    if (url.includes("/rest/v1/rpc/get_my_profile")) {
      return json(route, [{ id: "profile-mock-1", role: "manager", full_name: "Manager Test", establishment_id: "est-1", establishment_name: "AUTO DYALI Agadir" }]);
    }
    if (url.includes("/rest/v1/rpc/registrer_paiement_facture_avec_cheque")) {
      return json(route, { ok: true, solde_restant: 0, already_recorded: false });
    }
    // CHÈQUES MÉGA PRO (0053) : enveloppes POS atomiques. L'ordre compte —
    // `…_avec_cheques` contient le nom de la RPC legacy en préfixe.
    if (url.includes("/rest/v1/rpc/create_pos_sale_v2_avec_cheques")) return json(route, "sale-mock-1");
    if (url.includes("/rest/v1/rpc/create_pos_sale_v2")) return json(route, "sale-mock-1");
    if (url.includes("/rest/v1/rpc/pos_checkout_intervention_avec_cheques")) {
      return json(route, { ok: true, sale_id: "sale-mock-1", sale_status: "paid", idempotent: false });
    }
    if (url.includes("/rest/v1/rpc/pos_checkout_intervention")) {
      return json(route, { ok: true, sale_id: "sale-mock-1", sale_status: "paid", idempotent: false });
    }
    if (url.includes("/rest/v1/suppliers") && method === "GET") {
      return json(route, [{
        id: "sup-1", name: "Fournisseur Pièces SARL", contact_name: "Karim", phone: "+212611111111",
        email: "contact@pieces.test", notes: null, balance_due: 1200,
      }]);
    }
    if (url.includes("/rest/v1/supplier_invoices") && method === "GET") {
      return json(route, [{
        id: "fac-1", number: "FA-2026-001", invoice_date: "2026-12-15", due_date: "2026-12-30",
        total: 1200, paid_amount: 0, status: "a_payer", purchase_order_id: null,
      }]);
    }
    if (url.includes("/rest/v1/cheque_notifications") && method === "GET") return json(route, []);
    if (url.includes("/rest/v1/cheque_messages") && method === "GET") return json(route, []);
    if (url.includes("/rest/v1/cheque_events") && method === "GET") return json(route, []);
    if (url.includes("/rest/v1/cheques") && method === "GET") return json(route, CHECK_ROWS);
    if (url.includes("/rest/v1/cheques") && (method === "POST" || method === "PATCH")) {
      return json(route, { id: "chq-new", number: "CHQ-NEW", bank: "CIH Bank" });
    }
    if (url.includes("/rest/v1/") && method === "GET") return json(route, []);
    return route.fallback();
  });
}

async function loginManager(page: Page) {
  await page.goto("/connexion/");
  await page.getByPlaceholder(/dientifiant|email/i).fill("manager@autodyali.test");
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter/i }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/tableau-de-bord"), { timeout: 30000 });
}

async function gotoCheques(page: Page) {
  await page.goto("/tableau-de-bord/cheques/");
  await expect(page.getByRole("heading", { name: "Chèques", exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText("Société Atlas").first()).toBeVisible({ timeout: 15000 });
}

const RESOLUTIONS = [
  { name: "mobile-320", width: 320, height: 720 },
  { name: "mobile-375", width: 375, height: 812 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablette-768", width: 768, height: 1024 },
  { name: "tablette-1024", width: 1024, height: 768 },
  { name: "desktop-1366", width: 1366, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "desktop-1920", width: 1920, height: 1080 },
];

test.describe.configure({ mode: "serial" });

test.describe("Chèques MEGA PRO — registre, fiche, dates, banques, photo (mocks)", () => {
  test("registre central client + fournisseur — 8 résolutions sans débordement", async ({ page }) => {
    await installMocks(page);
    await loginManager(page);
    for (const r of RESOLUTIONS) {
      await page.setViewportSize({ width: r.width, height: r.height });
      if (r === RESOLUTIONS[0]) await gotoCheques(page);
      else await page.goto("/tableau-de-bord/cheques/");
      await expect(page.getByText("Société Atlas").first()).toBeVisible({ timeout: 15000 });
      await expect(page.locator("table").getByText("Émis fournisseur", { exact: true }).first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `débordement horizontal à ${r.width}px`).toBeLessThanOrEqual(2);
      await page.screenshot({ path: `${SHOTS}/registre-${r.name}.png`, fullPage: false });
    }
  });

  test("fiche chèque : URL signée temporaire, banque historique BMCE conservée, sens, notifications/historique", async ({ page }) => {
    await installMocks(page);
    await loginManager(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await gotoCheques(page);
    // Ligne fournisseur avec banque historique BMCE
    await page.getByRole("cell", { name: /BMCE/ }).first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("Notifications internes (manager / caisse)")).toHaveCount(1);
    await expect(drawer.getByText("Historique", { exact: true })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Valider le chèque (distinct)" })).toBeVisible();
    // Valeur historique préservée dans le référentiel banque
    const bankSelect = drawer.locator("select").nth(1);
    await expect(bankSelect).toHaveValue("BMCE");
    await expect(bankSelect.locator("option", { hasText: "BMCE (valeur existante)" })).toHaveCount(1);
    await page.screenshot({ path: `${SHOTS}/fiche-fournisseur-historique-1366.png`, fullPage: false });

    // Fermer puis ouvrir la fiche client avec photo privée → URL signée simulée
    await drawer.getByLabel("Fermer").click();
    await page.getByRole("cell", { name: /Attijariwafa/ }).first().click();
    const drawer2 = page.getByRole("dialog");
    await expect(drawer2.getByRole("img", { name: /Photo privée du chèque/ })).toBeVisible({ timeout: 10000 });
    const src = await drawer2.getByRole("img", { name: /Photo privée du chèque/ }).getAttribute("src");
    expect(src).toContain("/storage/v1/object/sign/mock-cheque.png");
    await page.screenshot({ path: `${SHOTS}/fiche-client-photo-1366.png`, fullPage: false });

    // Mobile : drawer sans débordement
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/fiche-client-390.png`, fullPage: false });
  });

  test("formulaire : date FR postdatée conservée en ISO, banques référentiel, photo privée validée sans data URL", async ({ page }) => {
    await installMocks(page);
    await loginManager(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await gotoCheques(page);

    // Banque : référentiel unique
    const form = page.locator("form").filter({ hasText: "Nouveau chèque (saisie manuelle)" });
    const bankSelect = form.locator("select").nth(1);
    await expect(bankSelect.locator("option", { hasText: "Attijariwafa Bank" })).toHaveCount(1);
    await expect(bankSelect.locator("option", { hasText: "CIH Bank" })).toHaveCount(1);
    await expect(bankSelect.locator("option", { hasText: "Bank of Africa" })).toHaveCount(1);

    // Date postdatée : saisie JJ/MM/AAAA → stockage ISO pour l'échéance effective
    const dateWrap = form.getByText("Date d’échéance initiale", { exact: true }).locator("xpath=..");
    const dateInput = dateWrap.locator("input").first();
    await dateInput.fill("31/12/2027");
    await dateInput.press("Tab");
    const effective = form.getByText("Échéance effective (calculée)", { exact: true }).locator("xpath=..").locator("input");
    await expect(effective).toHaveValue("2027-12-31");
    await page.screenshot({ path: `${SHOTS}/formulaire-date-banque-1366.png`, fullPage: false });

    // Photo : format refusé explicite
    const fileInput = form.locator('input[type="file"]');
    await fileInput.setInputFiles({ name: "faux.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    await expect(form.getByRole("alert")).toContainText("Format photo non supporté");

    // Photo : PNG accepté, aperçu local uniquement (aucune data URL persistée)
    await fileInput.setInputFiles({ name: "cheque.png", mimeType: "image/png", buffer: PNG });
    await expect(form.getByRole("img", { name: "Aperçu photo chèque" })).toBeVisible();
    const previewSrc = await form.getByRole("img", { name: "Aperçu photo chèque" }).getAttribute("src");
    expect(previewSrc).toMatch(/^blob:/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/formulaire-photo-390.png`, fullPage: false });
  });

  test("POS : fenêtre secondaire chèque (photo privée, champs obligatoires, banques)", async ({ page }) => {
    await installMocks(page);
    await loginManager(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/tableau-de-bord/point-de-vente/");
    await expect(page.getByPlaceholder(/Rechercher un produit/)).toBeVisible({ timeout: 20000 });

    // Le bouton mode « Chèque » ouvre la fenêtre secondaire dédiée.
    await page.getByRole("button", { name: /^Chèque$/ }).first().click();
    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible({ timeout: 10000 });
    await expect(modal.getByText(/La reconnaissance automatique n’est activée que si un lecteur compatible/)).toBeVisible();
    // Sélection banque + capture photo privée dans la fenêtre secondaire
    const scope = modal;
    const bankSelect = scope.locator("select").filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first();
    await expect(bankSelect).toBeVisible();
    await bankSelect.selectOption("Attijariwafa Bank");
    const fileInput = scope.locator('input[type="file"]').first();
    await fileInput.setInputFiles({ name: "cheque-pos.png", mimeType: "image/png", buffer: PNG });
    await expect(scope.getByRole("img", { name: "Photo du chèque capturée" })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Photo enregistrée dans le stockage privé/).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/pos-cheque-1366.png`, fullPage: false });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SHOTS}/pos-cheque-390.png`, fullPage: false });
  });

  test("fournisseur : paiement facture par chèque (RPC atomique 0053, photo privée, dates FR, banque)", async ({ page }) => {
    await installMocks(page);
    await loginManager(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/tableau-de-bord/fournisseurs/");
    await expect(page.getByText("Fournisseur Pièces SARL").first()).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Ouvrir la fiche" }).first().click();
    const fiche = page.getByRole("dialog", { name: "Fiche fournisseur" });
    await expect(fiche).toBeVisible();
    await fiche.getByRole("button", { name: "Factures", exact: true }).click();
    await expect(fiche.getByText("FA-2026-001").first()).toBeVisible({ timeout: 10000 });
    await fiche.getByRole("button", { name: "Paiement", exact: true }).click();

    const paiement = page.getByRole("dialog", { name: /Paiement — facture FA-2026-001/ });
    await expect(paiement).toBeVisible();
    await paiement.locator("#modale-paiement-mode").selectOption("cheque");

    const cheque = page.getByRole("dialog", { name: "Détails du chèque fournisseur" });
    await expect(cheque).toBeVisible({ timeout: 10000 });
    await expect(cheque.getByText("Détails du chèque émis")).toBeVisible();

    // Référentiel bancaire unique dans le formulaire fournisseur
    const bankSelect = cheque.locator("select").filter({ has: page.locator('option[value="Attijariwafa Bank"]') }).first();
    await expect(bankSelect.locator("option", { hasText: "CIH Bank" })).toHaveCount(1);
    await bankSelect.selectOption("CIH Bank");

    // Dates métier : saisie FR JJ/MM/AAAA, échéance postdatée
    const echeance = cheque.getByText("Date d'échéance", { exact: true }).locator("xpath=..").locator("input").first();
    await echeance.fill("15/01/2027");
    await echeance.press("Tab");
    await expect(echeance).toHaveValue("15/01/2027");
    const remise = cheque.getByText("Date prévue de remise", { exact: true }).locator("xpath=..").locator("input").first();
    await remise.fill("10/01/2027");
    await remise.press("Tab");
    await expect(remise).toHaveValue("10/01/2027");

    // Numéro obligatoire pour la validation métier
    await cheque.getByText("Numéro de chèque *", { exact: true }).locator("xpath=..").locator("input").fill("CHQ-F-9001");

    // Photo : PDF refusé, PNG accepté en aperçu local (aucune data URL)
    const fileInput = cheque.locator('input[type="file"]').first();
    await fileInput.setInputFiles({ name: "faux.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    await expect(cheque.getByRole("alert")).toContainText("Format photo non supporté");
    await fileInput.setInputFiles({ name: "cheque-fournisseur.png", mimeType: "image/png", buffer: PNG });
    const preview = cheque.getByRole("img", { name: "Photo du chèque fournisseur" });
    await expect(preview).toBeVisible();
    expect(await preview.getAttribute("src")).toMatch(/^blob:/);
    await page.screenshot({ path: `${SHOTS}/fournisseur-cheque-1366.png`, fullPage: false });

    // Mobile : modale sans débordement horizontal
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/fournisseur-cheque-390.png`, fullPage: false });

    // Validation : RPC atomique 0053 + upload privé simulé, succès explicite
    await page.setViewportSize({ width: 1366, height: 900 });
    await cheque.getByRole("button", { name: "Valider les détails", exact: true }).click();
    await paiement.getByRole("button", { name: "Enregistrer le paiement", exact: true }).click();
    await expect(page.getByText(/Paiement de 1200\.00 MAD enregistré sur FA-2026-001/)).toBeVisible({ timeout: 15000 });
  });
});

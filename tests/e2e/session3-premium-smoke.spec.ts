import { test, expect, type Page } from "@playwright/test";
import { installSupabaseMocks } from "./mock-supabase";

/**
 * AUTO DYALI — Session 3 « Next-Generation Premium » — SMOKE DE VALIDATION.
 * Périmètre : dashboard KPI hiérarchique, système DataTable entreprise
 * (recherche, pagination, cartes smartphone, colonnes tablette), badges de
 * statut, régressions POS / nav premium / SA / Employé.
 * 100 % mocks — aucune donnée réelle.
 */

const SHOTS = "docs/sessions/session-3/reparation-interface-modules/PREUVES/valid-ux/apres-premium";

const MANAGER_FEATURES = [
  "dashboard", "clients", "vehicles", "catalogue", "stock", "pos",
  "invoices", "quotes", "suppliers", "reports_basic", "support",
  "appointments", "employees", "purchasing",
];

/** 12 factures fictives → teste la pagination (10 par page) et la recherche. */
const FACTURES = Array.from({ length: 12 }).map((_, i) => ({
  id: `fac-${i + 1}`,
  number: `FAC-2026-${String(i + 1).padStart(3, "0")}`,
  issued_at: `2026-12-${String(10 + (i % 10)).padStart(2, "0")}T10:00:00Z`,
  total: 500 + i * 100,
  sales: { reference: `VTE-${String(i + 1).padStart(3, "0")}`, status: i % 3 === 0 ? "paid" : "partial", paid_total: i % 3 === 0 ? 500 + i * 100 : 250 },
}));

async function mesurerOverflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return { overflow: Math.max(doc.scrollWidth, document.body?.scrollWidth ?? 0) - doc.clientWidth };
  });
}

async function connexionManager(page: Page) {
  await installSupabaseMocks(page, { role: "manager", profileRole: "manager" });
  await page.route("**/rest/v1/rpc/my_features", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MANAGER_FEATURES.map((f) => ({ feature_key: f, enabled: true }))) }));
  await page.route("**/rest/v1/invoices*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FACTURES) }));
  await page.goto("/connexion/");
  await page.getByPlaceholder(/email/i).fill("user@test.local");
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter|connexion/i }).click();
  await page.waitForTimeout(900);
}

test.describe("Dashboard Manager — 8 KPI compacts uniformes", () => {
  for (const [name, w, h] of [["phone-390", 390, 844], ["tablet-768", 768, 1024], ["desktop-1440", 1440, 900]] as Array<[string, number, number]>) {
    test(`8 KPI compacts + bannière véhicule @ ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await connexionManager(page);
      await page.goto("/tableau-de-bord/");
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(1500);
      // Refonte compacte : les 8 KPI réels (CA, Résultat, 6 opérationnels) sont
      // présentés en cartes uniformes ; l'ancienne hiérarchie héros/compact est retirée.
      const kpis = page.locator("main .dash-kpi");
      await expect(kpis).toHaveCount(8, { timeout: 8000 });
      await expect(kpis.first()).toBeVisible();
      await expect(page.locator("section[aria-label='Présentation AUTO DYALI']")).toBeVisible();
      await expect(page.locator("main .ad-kpi-hero")).toHaveCount(0);
      await expect(page.locator("main .ad-kpi-compact")).toHaveCount(0);
      const m = await mesurerOverflow(page);
      expect(m.overflow, `overflow @ dashboard ${name}`).toBeLessThanOrEqual(2);
      await page.screenshot({ path: `${SHOTS}/dashboard-refonte-${name}.png`, fullPage: false });
    });
  }
});

test.describe("Système DataTable entreprise — Facturation (données mockées)", () => {
  test("PC : tableau, pagination moderne, recherche intégrée", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionManager(page);
    await page.goto("/tableau-de-bord/facturation/");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1400);

    // Barre d'outils : recherche intégrée
    const recherche = page.getByLabel("Rechercher une facture, une vente…");
    await expect(recherche).toBeVisible({ timeout: 8000 });

    // 10 lignes affichées (parPage=10) + pagination moderne « 1–10 sur 12 »
    const lignes = page.locator(".ad-table tbody tr");
    await expect(lignes).toHaveCount(10);
    await expect(page.getByText("1–10 sur 12")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/datatable-facturation-1440.png`, fullPage: false });

    // Page 2 → lignes 11–12
    await page.getByRole("button", { name: "Page suivante" }).click();
    await expect(page.getByText("11–12 sur 12")).toBeVisible();
    await expect(lignes).toHaveCount(2);

    // Recherche intégrée (insensible à la casse) — 1 seul résultat
    await recherche.fill("fac-2026-003");
    await page.waitForTimeout(400);
    await expect(lignes).toHaveCount(1);
    await expect(page.getByText("1 résultat").first()).toBeVisible();
    await recherche.fill("");
    await page.waitForTimeout(300);
  });

  test("Smartphone 390 : cartes intelligentes (tableau masqué), actions accessibles", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await connexionManager(page);
    await page.goto("/tableau-de-bord/facturation/");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1400);

    // Tableau masqué, cartes affichées
    await expect(page.locator(".ad-table .table-wrap")).toBeHidden();
    const cartes = page.locator(".ad-table article");
    await expect(cartes.first()).toBeVisible({ timeout: 8000 });
    // Information prioritaire visible dans la carte (numéro de facture)
    await expect(cartes.first()).toContainText("FAC-2026-001");
    // Action directe accessible (≥ 44px)
    const action = cartes.first().getByRole("button", { name: /PDF \/ Imprimer/i });
    await expect(action).toBeVisible();
    const box = await action.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const m = await mesurerOverflow(page);
    expect(m.overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/datatable-facturation-cartes-390.png`, fullPage: false });
  });

  test("Tablette 768 : colonnes adaptées (Vente masquée sous md, Paiement masquée sous lg)", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await connexionManager(page);
    await page.goto("/tableau-de-bord/facturation/");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1400);
    await expect(page.locator(".ad-table .table-wrap")).toBeVisible({ timeout: 8000 });
    // En-têtes visibles à 768 : Facture, Date, Total (Vente = hidden md:table-cell → visible dès md/768…
    // à 768 exact, md s'applique (min-width 768) → Vente visible ; Paiement = lg → masqué.
    await expect(page.getByRole("columnheader", { name: "Facture" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Paiement" })).toBeHidden();
    const m = await mesurerOverflow(page);
    expect(m.overflow).toBeLessThanOrEqual(2);
  });
});

test.describe("Rapports avancés — DataTable + KPI compacts", () => {
  test("PC 1440 : 8 KPI compacts + état vide illustré", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionManager(page);
    await page.goto("/tableau-de-bord/rapports/");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1600);
    await expect(page.locator(".ad-kpi-compact").first()).toBeVisible({ timeout: 8000 });
    expect(await page.locator(".ad-kpi-compact").count()).toBeGreaterThanOrEqual(8);
    // Tableau top produits (données mock vides → état vide illustré sobre,
    // côté tableau desktop ; la carte mobile hidden est un doublon DOM légitime)
    await expect(page.locator(".ad-table .table-wrap").getByText("Aucune vente détaillée sur la période")).toBeVisible({ timeout: 8000 });
    const m = await mesurerOverflow(page);
    expect(m.overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}/rapports-avancees-1440.png`, fullPage: false });
  });
});

test.describe("Régressions (déploiements 80224c9 / 41367fc / 9dd1712)", () => {
  test("POS Point de vente : nav premium ABSENTE + POS rendu", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connexionManager(page);
    await page.goto("/tableau-de-bord/point-de-vente/");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);
    await expect(page.locator(".ad-nav-premium")).toHaveCount(0);
    await expect(page.locator("[class*='pos-']").first()).toBeVisible({ timeout: 8000 });
  });

  test("Super Admin entreprises (1440) : nav premium + fil intacts", async ({ page }) => {
    await installSupabaseMocks(page, { role: "saas_admin", profileRole: "saas_admin" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/connexion/");
    await page.getByPlaceholder(/email/i).fill("admin@autodyali.test");
    await page.getByPlaceholder(/mot de passe/i).fill("password123");
    await page.getByRole("button", { name: /se connecter|connexion/i }).click();
    await page.waitForTimeout(900);
    await page.goto("/super-admin/entreprises/");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1000);
    await expect(page.locator(".ad-nav-premium").first()).toBeVisible({ timeout: 8000 });
    await expect(page.locator(".ad-fil").first()).toBeVisible();
  });
});
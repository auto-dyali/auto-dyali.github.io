import { test, expect, type Page } from "@playwright/test";
import { installSupabaseMocks, type MockRole } from "./mock-supabase";
import { PLAN_FEATURES_MOCK } from "./fixtures-achats-p1";

/**
 * AUTO DYALI — Forfaits STANDARD/SILVER/GOLD — source de vérité + mise à niveau.
 *
 * 100 % MOCKS (migration 0102) : `my_plan`, `plan_features` et
 * `demander_mise_a_niveau` sont simulés. Aucun appel réseau Supabase, aucune
 * donnée réelle. Valide :
 *   - le forfait affiché en bas du menu = forfait RÉEL lu serveur (my_plan),
 *     plus jamais déduit des fonctionnalités ;
 *   - « Forfait indisponible » si le serveur ne répond pas (pas de STANDARD inventé) ;
 *   - ModuleVerrouille affiche le VRAI motif (forfait requis vs actuel, ou
 *     permissions granulaires) ;
 *   - « Demander une mise à niveau » ouvre une modale, enregistre une demande
 *     (RPC mockée) et affiche une confirmation réelle.
 *
 * NB : tests mock — complètent (ne remplacent pas) la validation SQL STAGING
 * réelle (scripts/plans/test-0102-plan-source-unique.sql).
 */

const SHOTS = "docs/sessions/plans-source-unique/PREUVES/e2e";

const BASE_FEATURES = [
  "dashboard", "clients", "vehicles", "catalogue", "stock", "pos",
  "invoices", "quotes", "suppliers", "reports_basic", "support",
];

type Opts = { plan: string | null; features?: string[]; role?: MockRole };

async function setup(page: Page, opts: Opts) {
  const role = opts.role ?? "manager";
  await installSupabaseMocks(page, { role, profileRole: role });
  const features = opts.features ?? BASE_FEATURES;
  await page.route("**/rest/v1/rpc/my_features", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(features.map((feature_key) => ({ feature_key, enabled: true }))),
    }));
  await page.route("**/rest/v1/rpc/my_plan", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(opts.plan),
    }));
  await page.route("**/rest/v1/plan_features*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PLAN_FEATURES_MOCK) }));
  await page.route("**/rest/v1/rpc/demander_mise_a_niveau", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, id: "req-1", status: "en_attente", message: "Demande de mise à niveau enregistrée." }),
    }));
}

async function connexion(page: Page) {
  await page.goto("/connexion/");
  await page.getByPlaceholder(/email/i).fill("user@test.local");
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter|connexion/i }).click();
  await page.waitForTimeout(1500);
}

test.describe("Forfaits AUTO DYALI — source de vérité + mise à niveau (Manager)", () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  test.setTimeout(120_000);

  test("bas de menu : le forfait réel (SILVER) est affiché, pas déduit", async ({ page }) => {
    await setup(page, { plan: "silver" });
    await connexion(page);
    await page.goto("/tableau-de-bord/");
    await page.waitForTimeout(800);
    // Le forfait affiché vient de my_plan() = silver (les fonctionnalités du
    // mock ne contiennent ni ai/multisite/workshop : l'ancienne déduction
    // aurait affiché STANDARD).
    await expect(page.getByTestId("forfait-valeur")).toHaveText("SILVER");
    await page.screenshot({ path: `${SHOTS}/menu-forfait-silver.png`, fullPage: false });
  });

  test("bas de menu : serveur muet → « Forfait indisponible » (jamais STANDARD)", async ({ page }) => {
    await setup(page, { plan: null });
    await connexion(page);
    await page.goto("/tableau-de-bord/");
    await page.waitForTimeout(800);
    await expect(page.getByTestId("forfait-valeur")).toHaveText("Forfait indisponible");
    await page.screenshot({ path: `${SHOTS}/menu-forfait-indisponible.png`, fullPage: false });
  });

  test("ModuleVerrouille : forfait STANDARD → module SILVER indique le forfait requis", async ({ page }) => {
    await setup(page, { plan: "standard", features: BASE_FEATURES });
    await connexion(page);
    await page.goto("/tableau-de-bord/atelier"); // workshop = SILVER
    await page.waitForTimeout(800);
    const motif = page.getByTestId("module-verrouille-motif");
    await expect(motif).toBeVisible();
    await expect(motif).toContainText("nécessite le forfait SILVER");
    await expect(motif).toContainText("STANDARD");
    await expect(page.getByTestId("module-verrouille-forfait")).toContainText("SILVER");
    await expect(page.getByRole("button", { name: /Demander une mise à niveau/i })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/module-verrouille-requis.png`, fullPage: false });
  });

  test("ModuleVerrouille : module du forfait mais serveur non confirmé → motif honnête", async ({ page }) => {
    // Depuis 0103, l'ouverture d'un module est pilotée par la matrice
    // `plan_features` du forfait effectif. Ce cas simule une incohérence
    // (matrice : workshop ∈ SILVER, mais my_features ne le renvoie pas actif) :
    // le motif doit être honnête, sans inventer de forfait ni blâmer à tort
    // les « permissions granulaires » (mécanisme supprimé de my_features).
    await setup(page, { plan: "silver", features: BASE_FEATURES });
    await connexion(page);
    await page.goto("/tableau-de-bord/atelier");
    await page.waitForTimeout(800);
    const motif = page.getByTestId("module-verrouille-motif");
    await expect(motif).toBeVisible();
    await expect(motif).toContainText("inclus dans votre forfait SILVER");
    await expect(motif).toContainText("activation n'est pas confirmée");
    await page.screenshot({ path: `${SHOTS}/module-verrouille-incoherence.png`, fullPage: false });
  });

  test("« Demander une mise à niveau » : modale + enregistrement réel (RPC) + confirmation", async ({ page }) => {
    await setup(page, { plan: "standard", features: BASE_FEATURES });
    await connexion(page);
    await page.goto("/tableau-de-bord/atelier");
    await page.waitForTimeout(800);

    await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("STANDARD"); // forfait actuel affiché
    await page.screenshot({ path: `${SHOTS}/modale-demande-niveau.png`, fullPage: false });

    // Choix du forfait GOLD + commentaire, puis envoi.
    await dialog.locator('input[name="plan-demande"][value="gold"]').check();
    await dialog.getByLabel(/Commentaire/i).fill("Besoin de l'IA et du multi-sites.");
    await dialog.getByRole("button", { name: /Envoyer la demande/i }).click();

    // Confirmation réelle (message renvoyé par la RPC mockée).
    await expect(page.getByText("Demande de mise à niveau enregistrée.")).toBeVisible({ timeout: 5000 });
    await page.screenshot({ path: `${SHOTS}/modale-demande-niveau-confirmee.png`, fullPage: false });
  });
});

import { test, expect, type Page } from "@playwright/test";
import { installSupabaseMocks } from "./mock-supabase";

const CAPT = "tests/e2e/captures/chatbot-icones";
const VIEWPORTS = [
  { nom: "mobile", width: 390, height: 844 },
  { nom: "tablette", width: 768, height: 1024 },
  { nom: "ordinateur", width: 1280, height: 800 },
];

async function connecter(page: Page, role: "manager" | "saas_admin") {
  const keys = ["dashboard","clients","vehicles","stock","pos","invoices","quotes","suppliers","reports_basic","ai","whatsapp","cheques","workshop","appointments","purchasing","catalogue","stock_advanced","employees","tires","barcode","excel","reports_finance","alerts","crm","automation","analytics","multisite","custom_reports","advanced_permissions","advanced_suppliers","support"];
  await installSupabaseMocks(page, { role, loginOk: true, profileRole: role });
  await page.route("**/rest/v1/rpc/my_features**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(keys.map((feature_key) => ({ feature_key, enabled: true }))) }));
  await page.route("**/rest/v1/rpc/my_plan**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify("gold") }));
  await page.route("**/rest/v1/rpc/my_permissions**", (route) => {
    const mods = ["clients","vehicles","invoices","quotes","stock","suppliers","purchasing","cheques","workshop","appointments","reports_basic","sales"];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mods.map((module) => ({ module, can_view: true, can_create: true, can_update: true, can_delete: false }))) });
  });
  await page.route("**/rest/v1/chatbot_ai_config**", async (route) => {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ chatbot_enabled: true, whatsapp_enabled: true, language: "auto", ai_provider: "local", ai_model: "auto-dyali-regles-v1", response_tone: "professionnel" }) });
  });
  await page.goto("/connexion/");
  await page.getByPlaceholder(/email/i).fill(role === "saas_admin" ? "admin@autodyali.test" : "user@test.local");
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter|connexion/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/connexion"), { timeout: 20_000 });
}

for (const vp of VIEWPORTS) {
  test(`PRO — boutons 3D visibles, disjointes (${vp.nom})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await connecter(page, "manager");
    await page.goto("/tableau-de-bord", { waitUntil: "networkidle" });
    const bot = page.getByTestId("chatbot-flottant-bouton");
    const wa = page.getByTestId("whatsapp-flottant-bouton");
    await expect(bot).toBeVisible();
    await expect(wa).toBeVisible();
    const b = await bot.boundingBox();
    const w = await wa.boundingBox();
    expect(b && w).toBeTruthy();
    if (b && w) {
      const chevauche = !(w.y + w.height <= b.y + 2 || b.y + b.height <= w.y + 2);
      expect(chevauche, "boutons se chevauchent").toBe(false);
      // dans le viewport
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(w.x).toBeGreaterThanOrEqual(0);
    }
    await page.screenshot({ path: `${CAPT}/pro-${vp.nom}.png`, fullPage: false });
  });

  test(`SUPER ADMIN — boutons 3D visibles, disjointes (${vp.nom})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await connecter(page, "saas_admin");
    await page.goto("/super-admin/chatbot", { waitUntil: "networkidle" });
    const bot = page.getByTestId("chatbot-flottant-bouton");
    const wa = page.getByTestId("whatsapp-flottant-bouton");
    await expect(bot).toBeVisible();
    await expect(wa).toBeVisible();
    const b = await bot.boundingBox();
    const w = await wa.boundingBox();
    if (b && w) {
      const chevauche = !(w.y + w.height <= b.y + 2 || b.y + b.height <= w.y + 2);
      expect(chevauche).toBe(false);
    }
    await page.screenshot({ path: `${CAPT}/super-admin-${vp.nom}.png`, fullPage: false });
  });
}

test("SUPER ADMIN — tableau de bord : boutons 3D visibles, disjoints (ordinateur)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await connecter(page, "saas_admin");
  await page.goto("/super-admin/", { waitUntil: "networkidle" });
  const bot = page.getByTestId("chatbot-flottant-bouton");
  const wa = page.getByTestId("whatsapp-flottant-bouton");
  await expect(bot).toBeVisible();
  await expect(wa).toBeVisible();
  const b = await bot.boundingBox();
  const w = await wa.boundingBox();
  if (b && w) {
    const chevauche = !(w.y + w.height <= b.y + 2 || b.y + b.height <= w.y + 2);
    expect(chevauche, "boutons se chevauchent").toBe(false);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(w.x).toBeGreaterThanOrEqual(0);
  }
});

test("PRO — clic chatbot ouvre fenêtre au-dessus des boutons (pas de recouvrement)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await connecter(page, "manager");
  await page.goto("/tableau-de-bord", { waitUntil: "networkidle" });
  const bot = page.getByTestId("chatbot-flottant-bouton");
  await bot.click();
  const fen = page.getByTestId("chatbot-fenetre");
  await expect(fen).toBeVisible();
  const f = await fen.boundingBox();
  const b = await bot.boundingBox();
  expect(f && b).toBeTruthy();
  if (f && b) expect(f.y + f.height).toBeLessThanOrEqual(b.y + 4);
  await page.screenshot({ path: `${CAPT}/pro-fenetre-ouverte-ordinateur.png`, fullPage: false });
});

test("PRO — lien WhatsApp pointe vers /tableau-de-bord/whatsapp", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await connecter(page, "manager");
  await page.goto("/tableau-de-bord", { waitUntil: "networkidle" });
  const wa = page.getByTestId("whatsapp-flottant-bouton");
  await expect(wa).toHaveAttribute("href", /\/tableau-de-bord\/whatsapp/);
});

test("SUPER ADMIN — lien WhatsApp pointe vers /super-admin/whatsapp", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await connecter(page, "saas_admin");
  await page.goto("/super-admin/chatbot", { waitUntil: "networkidle" });
  const wa = page.getByTestId("whatsapp-flottant-bouton");
  await expect(wa).toHaveAttribute("href", /\/super-admin\/whatsapp/);
});

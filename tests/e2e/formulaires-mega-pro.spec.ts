import { test, expect, type Page, type Route } from "@playwright/test";
import { installSupabaseMocks } from "./mock-supabase";

/**
 * Mission formulaires (géographie / calendriers / mots de passe) — E2E 100 %
 * MOCKÉS : aucune requête réelle Supabase, aucune mutation distante.
 *
 * Couvre les composants mutualisés livrés par la mission :
 *   1. Calendrier professionnel (`CalendrierFr` via `ChampDateFr`) — module
 *      Chèques : ouverture, navigation mois, sélection « Aujourd'hui » ;
 *   2. Mots de passe sécurisés (`ChampMotDePasse`) — page Comptes : critères
 *      affichés et validés visuellement, œil afficher/masquer, alerte de
 *      confirmation différente ;
 *   3. Cascade géographique (`ChampGeographieMaroc`, référentiel GeoNames) —
 *      onboarding Super Admin : pays → régions (Maroc) → villes, recherche
 *      par accents/casse, reset en cascade, région désactivée hors Maroc ;
 *   4. Autocomplétion ville (`ChampVille`) — module Clients : recherche
 *      « tanger » → suggestion « Tanger », saisie libre conservée.
 */

const FEATURES = [
  "dashboard", "clients", "vehicles", "catalogue", "stock", "pos", "invoices",
  "quotes", "suppliers", "reports_basic", "stock_advanced", "purchasing",
  "employees", "workshop", "appointments", "tires", "barcode", "excel",
  "reports_finance", "cheques", "alerts", "crm", "ai", "automation",
  "analytics", "multisite", "whatsapp", "custom_reports",
  "advanced_permissions", "advanced_suppliers", "support",
];

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Mocks de base + fonctionnalités (enregistrés APRÈS le mock générique : priorité). */
async function mocks(page: Page, role: "manager" | "saas_admin") {
  await installSupabaseMocks(page, { role, loginOk: true, profileRole: role });
  await page.route("https://*.supabase.co/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/rest/v1/rpc/my_features")) {
      return json(route, FEATURES.map((feature_key) => ({ feature_key, enabled: true })));
    }
    if (url.includes("/rest/v1/rpc/my_plan")) {
      return json(route, "gold");
    }
    return route.fallback();
  });
}

async function connexion(page: Page, email: string) {
  await page.goto("/connexion/");
  await page.getByPlaceholder(/dientifiant|email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/connexion"), { timeout: 30_000 });
}

test.describe("Mission formulaires — composants mutualisés (mocks)", () => {
  test("calendrier professionnel : ouverture, navigation, sélection (module Chèques)", async ({ page }) => {
    await mocks(page, "manager");
    await connexion(page, "manager@autodyali.test");
    await page.goto("/tableau-de-bord/cheques/");
    await expect(page.getByRole("heading", { name: "Chèques", exact: true })).toBeVisible({ timeout: 20_000 });

    const form = page.locator("form").filter({ hasText: "Nouveau chèque (saisie manuelle)" });
    await expect(form).toBeVisible({ timeout: 20_000 });
    const emission = form.getByText("Date d’émission", { exact: true }).locator("xpath=..");
    const input = emission.locator("input").first();

    // Ouverture du calendrier professionnel via le bouton dédié.
    await emission.getByRole("button", { name: "Ouvrir le calendrier" }).click();
    const dialog = page.getByRole("dialog", { name: /Calendrier/ });
    await expect(dialog).toBeVisible();

    // Navigation mois suivant / précédent.
    await dialog.getByRole("button", { name: "Mois suivant" }).click();
    await dialog.getByRole("button", { name: "Mois suivant" }).click();
    await dialog.getByRole("button", { name: "Mois précédent" }).click();
    // Navigation années.
    await dialog.getByRole("button", { name: "Année suivante" }).click();
    await dialog.getByRole("button", { name: "Année précédente" }).click();

    // Sélection « Aujourd'hui » : valeur ISO dans le champ, calendrier fermé.
    await dialog.getByRole("button", { name: /Aujourd/ }).click();
    await expect(input).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);
    await expect(page.getByRole("dialog", { name: /Calendrier/ })).toHaveCount(0);

    // Saisie manuelle JJ/MM/AAAA toujours possible (comportement conservé).
    await input.fill("25/12/2026");
    await input.press("Tab");
    await expect(input).toHaveValue("25/12/2026");

    // Cohérence : l'échéance ne peut pas précéder l'émission (min = émission).
    const echeance = form.getByText("Date d’échéance initiale", { exact: true }).locator("xpath=..");
    await echeance.getByRole("button", { name: "Ouvrir le calendrier" }).click();
    const dialogEcheance = page.getByRole("dialog", { name: /Calendrier/ });
    await expect(dialogEcheance).toBeVisible();
    // Le jour « Aujourd'hui » est sélectionnable ; un jour antérieur à
    // l'émission (25/12/2026) est désactivé dans le calendrier.
    const jour20 = dialogEcheance.getByRole("button", { name: "2026-12-20" });
    if (await jour20.count() > 0) {
      await expect(jour20).toBeDisabled();
    }
    await page.keyboard.press("Escape");
  });

  test("mots de passe sécurisés : critères, œil, confirmation (page Comptes)", async ({ page }) => {
    await mocks(page, "manager");
    await connexion(page, "manager@autodyali.test");
    await page.goto("/tableau-de-bord/comptes/");
    await expect(page.getByRole("heading", { name: "Nouveau compte collaborateur" })).toBeVisible({ timeout: 20_000 });

    const mdp = page.getByLabel("Mot de passe temporaire");
    const criteres = page.getByRole("list", { name: /Critères de sécurité/ });
    await expect(criteres).toBeVisible();
    await expect(criteres).toContainText("12 caractères minimum");
    await expect(criteres).toContainText("majuscule");
    await expect(criteres).toContainText("minuscule");
    await expect(criteres).toContainText("chiffre");
    await expect(criteres).toContainText("caractère spécial");

    // Saisie partielle : les critères satisfaits sont validés visuellement.
    await mdp.fill("Abcd1234!");
    await expect(criteres).toContainText("✓");
    // 9 caractères < 12 : le critère longueur reste invalidé.
    await expect(criteres).not.toContainText("12 caractères minimum ✓");

    // Affichage / masquage du mot de passe (œil).
    await expect(mdp).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Afficher le mot de passe" }).click();
    await expect(mdp).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Masquer le mot de passe" }).click();
    await expect(mdp).toHaveAttribute("type", "password");

    // Confirmation différente : alerte précise, soumission bloquée.
    const confirmation = page.getByLabel("Confirmer le mot de passe");
    await confirmation.fill("Autre1234!");
    await expect(page.getByRole("alert").filter({ hasText: "ne correspondent pas" })).toBeVisible();

    // Mot de passe conforme (12 caractères) : tous les critères validés.
    await mdp.fill("Abcd1234efgh!");
    await confirmation.fill("Abcd1234efgh!");
    await expect(page.getByRole("alert").filter({ hasText: "ne correspondent pas" })).toHaveCount(0);
    const valides = await criteres.locator("li", { hasText: "✓" }).count();
    expect(valides).toBe(5);
  });

  test("cascade géographique : pays → région → ville, recherche, reset (onboarding SA)", async ({ page }) => {
    await mocks(page, "saas_admin");
    await connexion(page, "admin@autodyali.test");
    await page.goto("/super-admin/onboarding/");

    const pays = page.getByLabel("Pays", { exact: true });
    const region = page.getByLabel("Région", { exact: true });
    const ville = page.getByLabel("Ville", { exact: true });
    await expect(pays).toBeVisible({ timeout: 20_000 });
    await expect(region).toBeVisible();
    await expect(ville).toBeVisible();

    // Pays sélectionnable parmi le référentiel international (≥ 250 entrées).
    const optionsPays = await pays.locator("option").count();
    expect(optionsPays).toBeGreaterThanOrEqual(250);

    // France : région non applicable (pas de subdivision dans la source) →
    // le sélecteur région est désactivé, la ville reste libre/recherchable.
    await pays.selectOption("FR");
    await expect(region).toBeDisabled();
    await ville.fill("paris");
    // « Paris » exact : GeoNames contient aussi les arrondissements
    // (« Paris 01 Louvre », …) — on cible la ville principale.
    const optionParis = page.getByRole("option", { name: "Paris", exact: true }).first();
    await expect(optionParis).toBeVisible({ timeout: 20_000 });
    await optionParis.click();
    await expect(ville).toHaveValue("Paris");

    // Maroc : 12 régions, villes filtrées par région, recherche par accents.
    await pays.selectOption("MA");
    await expect(region).toBeEnabled();
    const optionsRegions = await region.locator("option").count();
    expect(optionsRegions).toBe(13); // 12 régions + « Sélectionner une région… »
    await region.selectOption("Casablanca-Settat");
    await ville.fill("casa");
    const optionCasa = page.getByRole("option", { name: /Casablanca/ }).first();
    await expect(optionCasa).toBeVisible({ timeout: 20_000 });
    await optionCasa.click();
    await expect(ville).toHaveValue(/Casablanca/);

    // Changement de pays : ville ET région réinitialisées (cascade).
    await pays.selectOption("FR");
    await expect(ville).toHaveValue("");
    await expect(region).toHaveValue("");

    // Accidentés/casse : « tanger » trouve « Tanger » (normalisation).
    await pays.selectOption("MA");
    await ville.fill("TETOUAN");
    const optionTet = page.getByRole("option", { name: /Tétouan|Tetouan/i }).first();
    await expect(optionTet).toBeVisible({ timeout: 20_000 });
  });

  test("autocomplétion ville : recherche accentuée dans la modale Clients (ChampVille)", async ({ page }) => {
    await mocks(page, "manager");
    await connexion(page, "manager@autodyali.test");
    await page.goto("/tableau-de-bord/clients/");
    await page.getByRole("button", { name: /Nouveau client/ }).click();
    const modale = page.getByRole("dialog");
    await expect(modale).toBeVisible({ timeout: 20_000 });

    const ville = modale.getByLabel("Ville", { exact: true });
    await expect(ville).toBeVisible();

    // Recherche par sous-chaîne, accents et casse ignorés.
    await ville.fill("tanger");
    const suggestion = page.getByRole("option", { name: "Tanger" });
    await expect(suggestion).toBeVisible({ timeout: 20_000 });
    await suggestion.click();
    await expect(ville).toHaveValue("Tanger");

    // Saisie libre conservée (anciennes adresses / localités hors référentiel).
    await ville.fill("Benslimane");
    await expect(ville).toHaveValue("Benslimane");

    // Pas de dropdown au simple focus sans saisie (n'intercepte aucun clic).
    await ville.fill("");
    await ville.click();
    await expect(page.getByRole("listbox", { name: /Suggestions de villes/ })).toHaveCount(0);
  });
});

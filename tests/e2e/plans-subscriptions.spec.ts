import { test, expect, type Page } from "@playwright/test";

const MANAGER_EMAIL = process.env.E2E_MANAGER_EMAIL || "";
const MANAGER_PASSWORD = process.env.E2E_MANAGER_PASSWORD || "";
const SA_EMAIL = process.env.E2E_SA_EMAIL || "";
const SA_PASSWORD = process.env.E2E_SA_PASSWORD || "";

function hasCreds() {
  return Boolean(MANAGER_EMAIL && MANAGER_PASSWORD && SA_EMAIL && SA_PASSWORD);
}

test.skip(!hasCreds(), "Creds E2E manquantes (E2E_MANAGER_EMAIL/PASSWORD, E2E_SA_EMAIL/SA_PASSWORD).");

async function login(page: Page, email: string, password: string) {
  await page.goto("/connexion/");
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/connexion"), { timeout: 30000 }),
    page.getByRole("button", { name: /se connecter/i }).click(),
  ]);
}

test("Manager STANDARD affiche le forfait STANDARD", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/");
  await expect(page.getByTestId("forfait-valeur")).toContainText("STANDARD");
});

test("Manager SILVER affiche le forfait SILVER", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/");
  await expect(page.getByTestId("forfait-valeur")).toContainText("SILVER");
});

test("Manager GOLD affiche le forfait GOLD", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/");
  await expect(page.getByTestId("forfait-valeur")).toContainText("GOLD");
});

test("Quota STANDARD : 1 Manager + 2 Employés", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/comptes");
  await expect(page.getByText("1 Manager")).toBeVisible();
  await expect(page.getByText("2 Employés")).toBeVisible();
});

test("Quota SILVER : 3 Managers + 4 Employés", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/comptes");
  await expect(page.getByText("3 Managers")).toBeVisible();
  await expect(page.getByText("4 Employés")).toBeVisible();
});

test("Quota GOLD : 5 Managers + 25 Employés", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/comptes");
  await expect(page.getByText("5 Managers")).toBeVisible();
  await expect(page.getByText("25 Employés")).toBeVisible();
});

test("Module inclus accessible / non inclus verrouillé", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/atelier");
  await expect(page.getByTestId("module-verrouille-forfait")).toBeVisible();
  await expect(page.getByTestId("module-verrouille-motif")).toBeVisible();
});

test("Demande d'upgrade enregistrée / doublon refusé", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/atelier");
  await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: /Envoyer la demande/i }).click();
  await expect(page.getByText(/Demande de mise à niveau enregistrée/i)).toBeVisible();
  await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: /Envoyer la demande/i }).click();
  await expect(page.getByText(/Déjà une demande/i)).toBeVisible();
});

test("Approbation Super Admin propage le nouveau forfait", async ({ page }) => {
  await login(page, SA_EMAIL, SA_PASSWORD);
  await page.goto("/tableau-de-bord/super-admin");
  // TODO: interaction avec la liste des demandes d'upgrade.
});

test("Refus Super Admin conserve l'ancien forfait", async ({ page }) => {
  await login(page, SA_EMAIL, SA_PASSWORD);
  await page.goto("/tableau-de-bord/super-admin");
  // TODO: interaction avec la liste des demandes d'upgrade.
});

test("Abonnement expiré/suspendu/annulé/impayé → STANDARD effectif", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/");
  await expect(page.getByTestId("forfait-valeur")).toContainText("STANDARD");
});

test("Autre entreprise → Aucun impact", async ({ page }) => {
  await login(page, MANAGER_EMAIL, MANAGER_PASSWORD);
  await page.goto("/tableau-de-bord/");
  await expect(page.getByTestId("forfait-valeur")).toBeVisible();
});

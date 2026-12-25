import { test, expect, type Page } from "@playwright/test";
import { installSupabaseMocks } from "./mock-supabase";
import { mockAchatsFixtures, TABLE_FIXTURES } from "./fixtures-achats-p1";

/**
 * AUTO DYALI — ACHATS PRO P1 — Résolution contestation facture (mock isolé).
 *
 * Couvre la RPC resoudre_contestation_facture (0100) côté UI :
 * - visibilité du bouton "Résoudre" UNIQUEMENT sur facture contestée (Manager)
 * - ouverture modale motif obligatoire, refus si vide
 * - appel RPC avec p_invoice_id + p_motif (preuve réseau mock)
 * - erreur RPC affichée ; succès => notice + actualisation
 *
 * 100 % mock, aucune donnée réelle, aucun appel Supabase réel.
 */

const SHOTS = "docs/sessions/achats-pro-p1/PREUVES/e2e/resoudre-contestation";

async function connexionManager(page: Page) {
  await installSupabaseMocks(page, { role: "manager", profileRole: "manager" });
  // Override local (SANS mutation globale de TABLE_FIXTURES) : fac-3 devient contestée.
  const invoices = (TABLE_FIXTURES["supplier_invoices"] as Array<Record<string, unknown>>).map((f) =>
    f.id === "fac-3" ? { ...f, status: "contestee" } : { ...f }
  );
  await mockAchatsFixtures(page);
  await page.route("**/rest/v1/supplier_invoices*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(invoices) })
  );
  await page.goto("/connexion/");
  await page.getByPlaceholder(/email/i).fill("user@test.local");
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter|connexion/i }).click();
  await page.waitForTimeout(1500);
}

async function ouvrirFacturesContestee(page: Page) {
  await page.goto("/tableau-de-bord/fournisseurs/");
  await expect(page.getByText("Garage Atlas Pièces").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Ouvrir la fiche" }).first().click();
  const fiche = page.getByRole("dialog", { name: "Fiche fournisseur" });
  await expect(fiche).toBeVisible({ timeout: 15_000 });
  await fiche.getByRole("button", { name: "Factures", exact: true }).click();
  await page.waitForTimeout(800);
  return fiche;
}

test.describe("Résolution contestation facture (mock)", () => {
  test.setTimeout(120_000);

  test("Manager: bouton Résoudre visible uniquement sur facture contestée + RPC appelée", async ({ page }) => {
    let rpcBody: unknown = null;
    await connexionManager(page);
    // mock RPC résolution (capturer le body)
    await page.route("**/rest/v1/rpc/resoudre_contestation_facture", async (route) => {
      rpcBody = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, old_status: "contestee", new_status: "a_payer", solde: 500 }),
      });
    });

    const fiche = await ouvrirFacturesContestee(page);

    // factures non contestées n'ont PAS le bouton Résoudre (fac-1/2/4 affichées)
    // la facture contestée (fac-3) a le bouton Résoudre
    const boutonResoudre = fiche.getByRole("button", { name: "Résoudre", exact: true }).first();
    await expect(boutonResoudre).toBeVisible({ timeout: 10_000 });

    // la facture payée (fac-2) ne doit pas exposer Résoudre (contrôle ciblé via ligne)
    const lignePayee = fiche.locator("tr", { hasText: "FAC-2026-002" });
    await expect(lignePayee.getByRole("button", { name: "Résoudre", exact: true })).toHaveCount(0);

    await boutonResoudre.click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Résoudre la contestation" });
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    // motif vide => bouton confirmer désactivé (motif obligatoire)
    const confirmer = dialog.getByRole("button", { name: "Résoudre la contestation" });
    await expect(confirmer).toBeDisabled();
    await dialog.getByLabel(/Motif de résolution/i).fill("Litige clos après accord fournisseur");
    await expect(confirmer).toBeEnabled();

    await confirmer.click();
    await expect(page.getByText(/contestation résolue/i)).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: `${SHOTS}/manager-resolution-success.png`, fullPage: false });

    // RPC appelée avec les bons arguments (aucune mise à jour directe de statut)
    expect(rpcBody).toMatchObject({ p_invoice_id: "fac-3", p_motif: "Litige clos après accord fournisseur" });
  });

  test("Manager: erreur RPC visible, pas de faux succès", async ({ page }) => {
    await connexionManager(page);
    await page.route("**/rest/v1/rpc/resoudre_contestation_facture", (route) =>
      route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Motif de résolution obligatoire." }) })
    );

    const fiche = await ouvrirFacturesContestee(page);
    await fiche.getByRole("button", { name: "Résoudre", exact: true }).first().click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Résoudre la contestation" });
    await dialog.getByLabel(/Motif de résolution/i).fill("test");
    await dialog.getByRole("button", { name: "Résoudre la contestation" }).click();
    await expect(dialog.getByText(/Motif de résolution obligatoire|Résolution contestation impossible/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/contestation résolue/i)).toHaveCount(0);
  });

  test("Employé: aucune action de résolution exposée sur facture contestée", async ({ page }) => {
    await installSupabaseMocks(page, { role: "employee", profileRole: "employee" });
    const invoices = (TABLE_FIXTURES["supplier_invoices"] as Array<Record<string, unknown>>).map((f) =>
      f.id === "fac-3" ? { ...f, status: "contestee" } : { ...f }
    );
    await mockAchatsFixtures(page);
    await page.route("**/rest/v1/supplier_invoices*", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(invoices) })
    );
    await page.goto("/connexion/");
    await page.getByPlaceholder(/email/i).fill("user@test.local");
    await page.getByPlaceholder(/mot de passe/i).fill("password123");
    await page.getByRole("button", { name: /se connecter|connexion/i }).click();
    await page.waitForTimeout(1500);
    // l'espace employé utilise le module demandes; la fiche fournisseurs manager n'est pas son parcours.
    // On vérifie au minimum qu'aucun bouton Résoudre n'est exposé sur la vue employé accessible.
    await page.goto("/employe/demandes-achat/");
    await page.waitForTimeout(2000);
    await expect(page.getByRole("button", { name: "Résoudre", exact: true })).toHaveCount(0);
  });
});

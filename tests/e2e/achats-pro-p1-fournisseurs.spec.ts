import { test, expect, type Page } from "@playwright/test";
import { installSupabaseMocks, type MockRole } from "./mock-supabase";
import { mockAchatsFixtures } from "./fixtures-achats-p1";

/**
 * AUTO DYALI — ACHATS PRO P1 — VALIDATION NAVIGATEUR RÉELLE (mission revue
 * finale §3). Écrans modifiés en P1 : liste fournisseurs (recherche/tri/
 * pagination serveur P1-C), fiche 8 onglets (BC, BL, réceptions, factures +
 * paiements, retours/avoirs, historique = rapprochement P1-A, documents),
 * dashboard, demandes Manager + Employé.
 *
 * 100 % MOCKS (tests/e2e/fixtures-achats-p1.ts) : aucune donnée réelle,
 * aucun appel réseau Supabase, aucun compte réel. Captures + contrôle
 * d'overflow horizontal à 1920/1366/768/390/360.
 */

const SHOTS = "docs/sessions/achats-pro-p1/PREUVES/e2e";

const VIEWPORTS = [
  { name: "1920", width: 1920, height: 1080 },
  { name: "1366", width: 1366, height: 768 },
  { name: "768", width: 768, height: 1024 },
  { name: "390", width: 390, height: 844 },
  { name: "360", width: 360, height: 740 },
];

async function mesurerOverflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return Math.max(doc.scrollWidth, document.body?.scrollWidth ?? 0) - doc.clientWidth;
  });
}

async function connexion(page: Page, role: MockRole) {
  await installSupabaseMocks(page, { role, profileRole: role });
  await mockAchatsFixtures(page);
  await page.goto("/connexion/");
  await page.getByPlaceholder(/email/i).fill("user@test.local");
  await page.getByPlaceholder(/mot de passe/i).fill("password123");
  await page.getByRole("button", { name: /se connecter|connexion/i }).click();
  await page.waitForTimeout(1500);
}

async function capturer(page: Page, nom: string, vp: string) {
  const overflow = await mesurerOverflow(page);
  expect(overflow, `overflow horizontal @ ${nom} (${vp}px)`).toBeLessThanOrEqual(2);
  await page.screenshot({ path: `${SHOTS}/${vp}/${nom}.png`, fullPage: false });
}

const ONGLETS_FICHE = [
  ["Bons de commande", "fiche-bons-de-commande"],
  ["Bons de livraison", "fiche-bons-de-livraison"],
  ["Réceptions", "fiche-receptions"],
  ["Factures", "fiche-factures"],
  ["Retours & avoirs", "fiche-retours-avoirs"],
  ["Historique", "fiche-historique-rapprochement"],
  ["Documents", "fiche-documents"],
  ["Informations", "fiche-informations"],
] as const;

test.describe("ACHATS PRO P1 — Fournisseurs & Achats (Manager, 5 viewports)", () => {
  test.setTimeout(180_000);

  for (const vp of VIEWPORTS) {
    test.describe(`viewport ${vp.name}px`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test("liste, fiche (8 onglets + détail factures/paiements), dashboard, demandes", async ({ page }) => {
        await connexion(page, "manager");

        // --- Liste fournisseurs (P1-C : recherche/tri/pagination serveur) ---
        await page.goto("/tableau-de-bord/fournisseurs/");
        await expect(page.getByText("Garage Atlas Pièces").first()).toBeVisible({ timeout: 20_000 });
        await expect(page.getByLabel("Rechercher un fournisseur")).toBeVisible();
        await capturer(page, "01-liste-fournisseurs", vp.name);

        // --- Fiche fournisseur (modale) ---
        await page.getByRole("button", { name: "Ouvrir la fiche" }).first().click();
        const fiche = page.getByRole("dialog", { name: "Fiche fournisseur" });
        await expect(fiche).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("2 commande(s) au total").first()).toBeVisible({ timeout: 15_000 });

        for (const [labelOnglet, nomCapture] of ONGLETS_FICHE) {
          await fiche.getByRole("button", { name: labelOnglet, exact: true }).click();
          await page.waitForTimeout(900); // chargement des données de l'onglet (mocks)
          await capturer(page, `02-${nomCapture}`, vp.name);
        }

        // --- Factures : détail d'une facture → lignes + PAIEMENTS (0076) ---
        await fiche.getByRole("button", { name: "Factures", exact: true }).click();
        await page.waitForTimeout(600);
        await fiche.getByRole("button", { name: "Détail" }).first().click();
        await expect(page.getByText("Paiements de cette facture :")).toBeVisible({ timeout: 10_000 });
        await capturer(page, "03-facture-detail-paiements", vp.name);

        // Garde UI 0097 (frontend) : facture payée → pas de bouton Annuler,
        // facture sans paiement → bouton Annuler présent.
        await expect(fiche.getByRole("button", { name: "Annuler" }).first()).toBeVisible();

        await fiche.getByRole("button", { name: "Fermer" }).click();
        await expect(fiche).toBeHidden();

        // --- Dashboard ---
        await page.goto("/tableau-de-bord/");
        await page.waitForTimeout(2500);
        await capturer(page, "04-tableau-de-bord", vp.name);

        // --- Demandes d'achat (Manager) ---
        await page.goto("/tableau-de-bord/demandes-achat/");
        await page.waitForTimeout(2000);
        await capturer(page, "05-demandes-achat-manager", vp.name);
      });
    });
  }
});

test.describe("ACHATS PRO P1 — Demandes Employé (2 viewports clés)", () => {
  test.setTimeout(120_000);

  for (const vp of [VIEWPORTS[0], VIEWPORTS[3]]) {
    test.describe(`viewport ${vp.name}px`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test("espace employé : demandes d'achat", async ({ page }) => {
        await connexion(page, "employee");
        await page.goto("/employe/demandes-achat/");
        await page.waitForTimeout(2500);
        await capturer(page, "06-demandes-achat-employe", vp.name);
      });
    });
  }
});

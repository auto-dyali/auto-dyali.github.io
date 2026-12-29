import { test, expect, type Page } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * AUTO DYALI — Plans & Abonnements — validation E2E STAGING RÉELLE.
 * tests/e2e/plans-subscriptions.spec.ts
 *
 * Prérequis : fixtures provisionnées via
 *   node scripts/plans/provision-e2e-staging.mjs provision
 * qui écrit scripts/plans/e2e-credentials.local.json (non versionné) :
 *   { superadmin|standard|silver|gold|other: { email, password } }
 *
 * L'application doit être servie contre le projet STAGING yocufscgninxiihwiepa
 * (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY). Aucun appel
 * vers la Production.
 *
 * Couverture :
 *   - forfait réel affiché (my_plan) pour STANDARD / SILVER / GOLD ;
 *   - quotas par forfait (plans.max_users / max_employees, matrice 0105) et
 *     isolation RLS (seul l'établissement du compte est compté) ;
 *   - modules verrouillés selon la matrice plan_features (motif réel) ;
 *   - demande de mise à niveau (RPC demander_mise_a_niveau) + anti-doublon ;
 *   - refus Super Admin → ancien forfait conservé ;
 *   - acceptation Super Admin → forfait appliqué (admin_change_plan) et propagé ;
 *   - isolation multi-établissement (un upgrade ne touche pas les autres) ;
 *   - permissions : un Manager est refusé sur /super-admin/ ;
 *   - rétrogradation automatique (0106) : abonnement hors vigueur → STANDARD.
 *
 * Les tests sont SÉRIELS (mutations d'état coordonnées : demandes, décisions,
 * expiration d'abonnement). Chaque test utilise un contexte navigateur neuf.
 */

const CREDS_PATH = join(process.cwd(), "scripts/plans/e2e-credentials.local.json");

type Cred = { email: string; password: string };
type Creds = Partial<Record<"superadmin" | "standard" | "silver" | "gold" | "other", Cred>>;

function loadCreds(): Creds | null {
  if (!existsSync(CREDS_PATH)) return null;
  try {
    return JSON.parse(readFileSync(CREDS_PATH, "utf8")) as Creds;
  } catch {
    return null;
  }
}

const creds = loadCreds();
function cred(label: keyof Creds): Cred | undefined {
  return creds?.[label];
}

// UUID déterministes des fixtures (voir scripts/plans/provision-e2e-staging.mjs).
const ESTAB_IDS = {
  standard: "00000000-0000-0000-0000-000000000011",
  silver: "00000000-0000-0000-0000-000000000012",
  gold: "00000000-0000-0000-0000-000000000013",
  other: "00000000-0000-0000-0000-000000000014",
} as const;

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/** Passe l'abonnement actif d'un établissement en « expired » (service_role). */
async function expirerAbonnement(establishmentId: string): Promise<void> {
  if (!SUPABASE_URL || !SERVICE_KEY) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY absents");
  const headers = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };
  const findRes = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?establishment_id=eq.${establishmentId}` +
      `&status=in.(active,trial,past_due)&select=id,status&limit=1`,
    { headers },
  );
  if (!findRes.ok) throw new Error(`Lecture abonnement impossible (HTTP ${findRes.status})`);
  const rows = (await findRes.json()) as { id: string }[];
  if (!rows?.length) throw new Error("Aucun abonnement en vigueur à expirer");
  const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/subscriptions?id=eq.${rows[0].id}`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "expired" }),
  });
  if (!patchRes.ok) throw new Error(`Expiration impossible (HTTP ${patchRes.status})`);
}

/** Connexion via /connexion/ ; résout une fois la redirection post-auth. */
async function login(page: Page, label: keyof Creds) {
  const c = cred(label);
  if (!c) throw new Error(`Credential E2E manquante : ${String(label)}`);
  await page.goto("/connexion/");
  await page.getByPlaceholder("Identifiant ou email").fill(c.email);
  await page.getByPlaceholder("Mot de passe").fill(c.password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/connexion"), { timeout: 30_000 }),
    page.getByRole("button", { name: /se connecter/i }).click(),
  ]);
}

/** Forfait affiché en bas du menu (source : my_plan, jamais déduit). */
async function forfaitAffiche(page: Page): Promise<string> {
  await page.goto("/tableau-de-bord/");
  const elt = page.getByTestId("forfait-valeur");
  await expect(elt).toBeVisible({ timeout: 30_000 });
  await expect(elt).not.toHaveText(/Chargement|indisponible/i, { timeout: 30_000 });
  return (await elt.innerText()).trim();
}

/** Section « Demandes de mise à niveau » de la page Super Admin › Entreprises. */
function demandesSection(page: Page) {
  return page.locator('section[aria-label="Demandes de mise à niveau"]');
}

/** Traite une demande (acceptee/refusee) gérant le window.prompt de confirmation. */
async function traiterDemande(page: Page, etablissement: string, decision: "Accepter" | "Refuser") {
  const section = demandesSection(page);
  await expect(section).toBeVisible({ timeout: 30_000 });
  const ligne = section.getByRole("row").filter({ hasText: etablissement });
  await expect(ligne).toBeVisible({ timeout: 30_000 });
  page.once("dialog", (d) => d.accept("Décision E2E"));
  await ligne.getByRole("button", { name: decision, exact: true }).click();
}

test.describe.configure({ mode: "serial" });

test.describe("Plans & Abonnements — validation E2E STAGING réelle", () => {
  test.setTimeout(120_000);

  test.skip(
    !creds || !cred("superadmin") || !cred("standard") || !cred("silver") || !cred("gold") || !cred("other"),
    "Credentials E2E manquants : lancez « node scripts/plans/provision-e2e-staging.mjs provision ».",
  );

  // ------------------------------------------------------------------
  // A. Forfait réel affiché (my_plan) — lecture seule
  // ------------------------------------------------------------------
  test("Manager STANDARD voit le forfait STANDARD", async ({ page }) => {
    await login(page, "standard");
    expect(await forfaitAffiche(page)).toBe("STANDARD");
  });

  test("Manager SILVER voit le forfait SILVER", async ({ page }) => {
    await login(page, "silver");
    expect(await forfaitAffiche(page)).toBe("SILVER");
  });

  test("Manager GOLD voit le forfait GOLD", async ({ page }) => {
    await login(page, "gold");
    expect(await forfaitAffiche(page)).toBe("GOLD");
  });

  // ------------------------------------------------------------------
  // B. Quotas par forfait (0105) + isolation RLS (compte uniquement l'établissement)
  // ------------------------------------------------------------------
  test("Quotas STANDARD : 1 Manager / 2 Employés (isolation RLS)", async ({ page }) => {
    await login(page, "standard");
    await page.goto("/tableau-de-bord/comptes/");
    // « 1 / 1 utilisé(s) » : seul le manager de CE compte est compté (RLS),
    // jamais les 4 managers des fixtures → prouve l'isolation par établissement.
    await expect(page.getByText("1 / 1 utilisé(s)")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("0 / 2 utilisé(s)")).toBeVisible();
  });

  test("Quotas SILVER : 3 Managers / 4 Employés", async ({ page }) => {
    await login(page, "silver");
    await page.goto("/tableau-de-bord/comptes/");
    await expect(page.getByText("1 / 3 utilisé(s)")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("0 / 4 utilisé(s)")).toBeVisible();
  });

  test("Quotas GOLD : 5 Managers / 25 Employés", async ({ page }) => {
    await login(page, "gold");
    await page.goto("/tableau-de-bord/comptes/");
    await expect(page.getByText("1 / 5 utilisé(s)")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("0 / 25 utilisé(s)")).toBeVisible();
  });

  // ------------------------------------------------------------------
  // C. Modules verrouillés selon la matrice plan_features (motif réel)
  // ------------------------------------------------------------------
  test("STANDARD → Atelier (SILVER) verrouillé avec motif réel", async ({ page }) => {
    await login(page, "standard");
    await page.goto("/tableau-de-bord/atelier/");
    const motif = page.getByTestId("module-verrouille-motif");
    await expect(motif).toBeVisible({ timeout: 30_000 });
    await expect(motif).toContainText("nécessite le forfait SILVER");
    await expect(motif).toContainText("STANDARD");
    await expect(page.getByTestId("module-verrouille-forfait")).toBeVisible();
    await expect(page.getByRole("button", { name: /Demander une mise à niveau/i })).toBeVisible();
  });

  test("SILVER → Assistant IA (GOLD) verrouillé", async ({ page }) => {
    await login(page, "silver");
    await page.goto("/tableau-de-bord/assistant/");
    const motif = page.getByTestId("module-verrouille-motif");
    await expect(motif).toBeVisible({ timeout: 30_000 });
    await expect(motif).toContainText("nécessite le forfait GOLD");
  });

  test("GOLD → Assistant IA accessible (module chargé)", async ({ page }) => {
    await login(page, "gold");
    await page.goto("/tableau-de-bord/assistant/");
    await expect(page.getByTestId("module-verrouille-motif")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "AUTO DYALI AI" })).toBeVisible({ timeout: 30_000 });
  });

  // ------------------------------------------------------------------
  // D. Demande de mise à niveau + anti-doublon (e2e-standard)
  // ------------------------------------------------------------------
  test("Demande STANDARD→SILVER enregistrée puis doublon refusé", async ({ page }) => {
    await login(page, "standard");
    await page.goto("/tableau-de-bord/atelier/");

    // 1re demande : SILVER (pré-sélectionné) + commentaire.
    await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toContainText("STANDARD"); // forfait actuel affiché
    await dialog.locator('input[name="plan-demande"][value="silver"]').check();
    await dialog.getByLabel(/Commentaire/i).fill("Besoin du stock avancé et des employés (E2E).");
    await dialog.getByRole("button", { name: /Envoyer la demande/i }).click();
    await expect(page.getByText("Demande de mise à niveau enregistrée.")).toBeVisible({ timeout: 30_000 });

    // 2e demande immédiate : anti-doublon serveur (une seule en attente / étab.).
    await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
    const dialog2 = page.getByRole("dialog");
    await expect(dialog2).toBeVisible({ timeout: 30_000 });
    await dialog2.getByRole("button", { name: /Envoyer la demande/i }).click();
    await expect(page.getByText("Une demande de mise à niveau est déjà en cours.")).toBeVisible({ timeout: 30_000 });
  });

  // ------------------------------------------------------------------
  // E. Refus Super Admin → ancien forfait conservé (e2e-standard)
  // ------------------------------------------------------------------
  test("Super Admin refuse la demande → STANDARD conservé", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/entreprises/");
    await traiterDemande(page, "E2E Standard", "Refuser");
    await expect(page.getByText("Demande refusée")).toBeVisible({ timeout: 30_000 });

    // Le manager STANDARD conserve son forfait (même page, session manager).
    await login(page, "standard");
    expect(await forfaitAffiche(page)).toBe("STANDARD");
  });

  // ------------------------------------------------------------------
  // F. Acceptation Super Admin → forfait appliqué et propagé (e2e-standard → SILVER)
  // ------------------------------------------------------------------
  test("Super Admin accepte → SILVER appliqué, propagé et quotas mis à jour", async ({ page }) => {
    // 1. Le manager STANDARD émet une nouvelle demande SILVER (la précédente a été refusée).
    await login(page, "standard");
    await page.goto("/tableau-de-bord/atelier/");
    await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await dialog.locator('input[name="plan-demande"][value="silver"]').check();
    await dialog.getByRole("button", { name: /Envoyer la demande/i }).click();
    await expect(page.getByText("Demande de mise à niveau enregistrée.")).toBeVisible({ timeout: 30_000 });

    // 2. Le Super Admin accepte → admin_change_plan applique SILVER (journalisé).
    await login(page, "superadmin");
    await page.goto("/super-admin/entreprises/");
    await traiterDemande(page, "E2E Standard", "Accepter");
    await expect(page.getByText("Demande acceptée")).toBeVisible({ timeout: 30_000 });

    // 3. Propagation côté manager : forfait SILVER (même page, session manager).
    await login(page, "standard");
    expect(await forfaitAffiche(page)).toBe("SILVER");

    // 4. Le module Atelier (SILVER) est désormais accessible.
    await page.goto("/tableau-de-bord/atelier/");
    await expect(page.getByTestId("module-verrouille-motif")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Nouvel ordre/i })).toBeVisible({ timeout: 30_000 });

    // 5. Les quotas affichés passent à SILVER (3 Managers / 4 Employés).
    await page.goto("/tableau-de-bord/comptes/");
    await expect(page.getByText("1 / 3 utilisé(s)")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("0 / 4 utilisé(s)")).toBeVisible();
  });

  // ------------------------------------------------------------------
  // G. Refus conserve l'ancien forfait (e2e-silver → GOLD refusé)
  // ------------------------------------------------------------------
  test("SILVER demande GOLD puis refus → SILVER conservé", async ({ page }) => {
    await login(page, "silver");
    await page.goto("/tableau-de-bord/assistant/");
    await page.getByRole("button", { name: /Demander une mise à niveau/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await dialog.locator('input[name="plan-demande"][value="gold"]').check();
    await dialog.getByRole("button", { name: /Envoyer la demande/i }).click();
    await expect(page.getByText("Demande de mise à niveau enregistrée.")).toBeVisible({ timeout: 30_000 });

    await login(page, "superadmin");
    await page.goto("/super-admin/entreprises/");
    await traiterDemande(page, "E2E Silver", "Refuser");
    await expect(page.getByText("Demande refusée")).toBeVisible({ timeout: 30_000 });

    await login(page, "silver");
    expect(await forfaitAffiche(page)).toBe("SILVER");
  });

  // ------------------------------------------------------------------
  // H. Isolation multi-établissement (un upgrade ne touche pas les autres)
  // ------------------------------------------------------------------
  test("Autres établissements non impactés par l'upgrade de STANDARD", async ({ page }) => {
    // e2e-other reste STANDARD (son propre forfait), malgré l'upgrade de e2e-standard.
    await login(page, "other");
    expect(await forfaitAffiche(page)).toBe("STANDARD");

    // e2e-gold reste GOLD (aucune mutation à ce stade).
    await login(page, "gold");
    expect(await forfaitAffiche(page)).toBe("GOLD");
  });

  // ------------------------------------------------------------------
  // I. Permissions : un Manager est refusé sur /super-admin/
  // ------------------------------------------------------------------
  test("Manager refusé sur la zone Super Admin (permissions)", async ({ page }) => {
    await login(page, "standard");
    await page.goto("/super-admin/entreprises/");
    await expect(page.getByText(/Accès refusé/i)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/réservée à l’administrateur/i)).toBeVisible();
  });

  // ------------------------------------------------------------------
  // J. Rétrogradation automatique (0106) : abonnement hors vigueur → STANDARD
  // ------------------------------------------------------------------
  test("Abonnement expiré → rétrogradation STANDARD (0106)", async ({ page }) => {
    test.skip(!SUPABASE_URL || !SERVICE_KEY, "SUPABASE_SERVICE_ROLE_KEY absent : rétrogradation non vérifiable.");

    // Baseline : GOLD avec abonnement en vigueur, Assistant IA accessible.
    await login(page, "gold");
    expect(await forfaitAffiche(page)).toBe("GOLD");

    // On fait sortir l'abonnement de la vigueur (status expired, SANS suspendre
    // l'établissement) pour isoler la règle plan_effectif (0106).
    await expirerAbonnement(ESTAB_IDS.gold);

    // Le manager recharge : le forfait effectif retombe sur STANDARD.
    await login(page, "gold");
    expect(await forfaitAffiche(page)).toBe("STANDARD");
    await page.goto("/tableau-de-bord/assistant/");
    await expect(page.getByTestId("module-verrouille-motif")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("module-verrouille-motif")).toContainText("STANDARD");
  });
});
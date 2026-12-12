/**
 * AUTO DYALI — Chantier « comptes & prix » (12/12/2026)
 *
 * Tests sans réseau : ils verrouillent les décisions produit et le câblage
 * des écrans Super Admin avec les RPC réellement déployées.
 *
 * Exécution : node --test scripts/test-comptes-actions.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import {
  actionsPourCompte,
  confirmationSuppressionValide,
  formatPrix,
  peutSouscrire,
  peutSupprimerCompte,
  prixMensuelEffectif,
  totalSouscription,
  traduireErreurRpc,
} from "../src/lib/comptes-actions.ts";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const lire = (...chemin: string[]) => readFileSync(join(RACINE, ...chemin), "utf8");

type Role = "manager" | "employee";

/* ------------------------------------------------------------------ *
 * 1. Actions proposées par compte
 * ------------------------------------------------------------------ */

test("Un compte actif propose Modifier, Suspendre, Supprimer", () => {
  const actions = actionsPourCompte({ id: "u1", full_name: "A", role: "manager" as Role, is_active: true });
  assert.deepEqual(actions, ["modifier", "suspendre", "supprimer"]);
});

test("Un compte inactif propose Modifier, Réactiver, Supprimer", () => {
  const actions = actionsPourCompte({ id: "u1", full_name: "A", role: "employee" as Role, is_active: false });
  assert.deepEqual(actions, ["modifier", "reactiver", "supprimer"]);
});

test("La suppression de son propre compte est refusée côté interface", () => {
  const compte = { id: "u1", full_name: "A", role: "manager" as Role, is_active: true };
  assert.equal(peutSupprimerCompte(compte, "u1"), false);
  assert.equal(peutSupprimerCompte(compte, "u2"), true);
  assert.equal(peutSupprimerCompte(compte, null), false);
});

/* ------------------------------------------------------------------ *
 * 2. Confirmation de suppression
 * ------------------------------------------------------------------ */

test("La confirmation exige le nom exact, sans tenir compte de la casse ni des espaces", () => {
  assert.equal(confirmationSuppressionValide("  ahmed   benali ", "Ahmed Benali"), true);
  assert.equal(confirmationSuppressionValide("Ahmed", "Ahmed Benali"), false);
  assert.equal(confirmationSuppressionValide("", "Ahmed Benali"), false);
  assert.equal(confirmationSuppressionValide("Ahmed Benali", ""), false);
});

/* ------------------------------------------------------------------ *
 * 3. Traduction des erreurs serveur
 * ------------------------------------------------------------------ */

test("Une RPC absente est identifiée sans masquer le message d'origine", () => {
  const message = traduireErreurRpc('Could not find the function public.admin_delete_member_account(p_profile_id) (PGRST202)');
  assert.match(message, /migration/i);
  assert.match(message, /PGRST202/);
});

test("Un refus d'autorisation est traduit explicitement", () => {
  assert.match(traduireErreurRpc("ACCES_REFUSE : réservé au Super Admin."), /autorisation Super Admin/);
});

test("Une suppression avec documents comptables renvoie la règle de conservation", () => {
  assert.match(traduireErreurRpc("DOCUMENTS_COMPTABLES_PRESENTS : invoices, payments"), /conserv/);
});

test("La séparation des tâches de purge est expliquée", () => {
  assert.match(traduireErreurRpc("SEPARATION_DES_TACHES : le demandeur ne peut pas être le second approbateur."), /Séparation des tâches/);
});

test("Un code employé déjà pris (y compris fiche archivée) est expliqué", () => {
  const brut = 'duplicate key value violates unique constraint "employees_establishment_id_code_key"';
  assert.match(traduireErreurRpc(brut), /code employé est déjà utilisé/i);
});

test("Une erreur inconnue reste lisible", () => {
  assert.equal(traduireErreurRpc("boom"), "boom");
  assert.match(traduireErreurRpc(""), /inconnue/);
});

/* ------------------------------------------------------------------ *
 * 4. Prix réels — aucun montant inventé
 * ------------------------------------------------------------------ */

test("Un prix NULL est affiché « Non configuré », jamais 0", () => {
  assert.equal(formatPrix(null), "Non configuré");
  assert.equal(formatPrix(undefined), "Non configuré");
  assert.equal(formatPrix(0), "0.00 MAD");
  assert.equal(formatPrix(299.5), "299.50 MAD");
});

test("Le prix mensuel effectif utilise le mensuel puis le prorata annuel", () => {
  assert.equal(prixMensuelEffectif({ price_monthly: 300, price_yearly: 3000 }), 300);
  assert.equal(prixMensuelEffectif({ price_monthly: null, price_yearly: 1200 }), 100);
  assert.equal(prixMensuelEffectif({ price_monthly: null, price_yearly: null }), null);
});

test("Le total dépend du prix réel et de la durée, sinon il est bloqué", () => {
  assert.equal(totalSouscription({ price_monthly: 300, price_yearly: null }, 12), 3600);
  assert.equal(totalSouscription({ price_monthly: null, price_yearly: 1200 }, 6), 600);
  assert.equal(totalSouscription({ price_monthly: null, price_yearly: null }, 12), null);
  assert.equal(totalSouscription({ price_monthly: 300, price_yearly: null }, 0), null);
});

test("La souscription est impossible sans prix, sans établissement ou hors bornes", () => {
  assert.equal(peutSouscrire({ price_monthly: 300, price_yearly: null }, 12, 14), true);
  assert.equal(peutSouscrire({ price_monthly: null, price_yearly: null }, 12, 14), false);
  assert.equal(peutSouscrire({ price_monthly: 300, price_yearly: null }, 0, 14), false);
  assert.equal(peutSouscrire({ price_monthly: 300, price_yearly: null }, 121, 14), false);
  assert.equal(peutSouscrire({ price_monthly: 300, price_yearly: null }, 12, 400), false);
  assert.equal(peutSouscrire(null, 12, 14), false);
});

/* ------------------------------------------------------------------ *
 * 5. Câblage réel des écrans (analyse de sources)
 * ------------------------------------------------------------------ */

test("Managers : actions serveur et suppression définitive câblées", () => {
  const source = lire("src", "app", "super-admin", "managers", "page.tsx");
  assert.match(source, /actionsPourCompte/);
  assert.match(source, /AbonneActionsMenu/);
  assert.match(source, /rpc\("admin_update_manager"/);
  assert.match(source, /rpc\("admin_delete_member_account"/);
  assert.doesNotMatch(source, /from\("profiles"\)\s*\.update/);
});

test("Employés : suppression définitive et RPC de mise à jour câblées", () => {
  const source = lire("src", "app", "super-admin", "employes", "page.tsx");
  assert.match(source, /actionsPourCompte/);
  assert.match(source, /rpc\("admin_delete_member_account"/);
  assert.match(source, /rpc\("admin_update_member_account"/);
  assert.match(source, /weekly_hours: 40/);
});

test("Studio de souscription : l'établissement est transmis, jamais une chaîne vide", () => {
  const source = lire("src", "components", "subscription-studio.tsx");
  assert.match(source, /p_establishment_id: etablissementId/);
  assert.doesNotMatch(source, /p_establishment_id:\s*""\s*,/);
  assert.match(source, /prixMensuelEffectif/);
});

test("Abonnements : la colonne prix lit la table plans", () => {
  const source = lire("src", "app", "super-admin", "abonnements", "page.tsx");
  assert.match(source, /from\("plans"\)/);
  assert.match(source, /formatPrix/);
});

test("Entreprises : purge contrôlée (dry-run + confirmation) et plus d'appel p_id", () => {
  const source = lire("src", "app", "super-admin", "entreprises", "page.tsx");
  assert.match(source, /p_confirm_name/);
  assert.match(source, /p_dry_run: true/);
  assert.match(source, /admin_second_approve_purge_request/);
  assert.match(source, /admin_finalize_establishment_purge/);
  assert.match(source, /p_establishment_id: row\.id/);
  assert.doesNotMatch(source, /admin_purge_establishment",\s*\{\s*p_id/);
});

test("Connexion : un profil suspendu est déconnecté", () => {
  const source = lire("src", "app", "connexion", "page.tsx");
  assert.match(source, /is_active === false/);
  assert.match(source, /Compte suspendu/);
});

test("Migration 0045 : actions comptes et état de suspension présents", () => {
  const source = lire("supabase", "migrations", "0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql");
  assert.match(source, /admin_update_member_account/);
  assert.match(source, /admin_delete_member_account/);
  assert.match(source, /'is_active', coalesce\(p\.is_active, true\)/);
  assert.match(source, /drop function if exists public\.admin_purge_establishment\(uuid\)/);
  // La suppression doit anonymiser TOUTES les FK applicatives vers auth.users,
  // sinon `delete from auth.users` échoue (contraintes NO ACTION).
  assert.match(source, /delete from auth\.users where id = p_profile_id/);
  assert.match(source, /auth\.scim_users/);
  assert.match(source, /set profile_id = null/);
  for (const table of [
    "subscriptions_audit", "audit_log", "stock_movements", "inventory_counts",
    "payments", "cash_sessions", "expenses", "onboarding_requests",
    "support_tickets", "ticket_messages", "crm_leads", "invitations",
  ]) {
    assert.match(source, new RegExp(`\\('${table}',`), `référence ${table} non anonymisée`);
  }
});

test("Migration 0046 : updated_at et cycle de vie réparés", () => {
  const source = lire("supabase", "migrations", "0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql");
  assert.match(source, /add column if not exists updated_at/);
  assert.match(source, /subscriptions_touch_updated_at/);
  assert.match(source, /admin_renew_subscription/);
  assert.match(source, /admin_reactivate_subscription/);
  assert.match(source, /admin_expire_subscription/);
  assert.match(source, /returns jsonb/);
});

test("Les RPC void ne sont plus confondues avec un échec", () => {
  const source = lire("src", "components", "abonne-workspace.tsx");
  assert.match(source, /async function rpcVoid/);
  assert.match(source, /const ok = await rpcVoid\(nom, args\)/);
  assert.doesNotMatch(source, /const resultat = await rpc\(nom, args\);\s*setTraitement\(null\);\s*if \(resultat !== null\)/);
});

test("Une demande de purge interrompue est reprise depuis son état serveur", () => {
  const source = lire("src", "app", "super-admin", "entreprises", "page.tsx");
  assert.match(source, /admin_get_establishment_purge_request/);
  assert.match(source, /reprendrePurge/);
  assert.match(source, /p_confirm_name/);
  assert.match(source, /admin_second_approve_purge_request/);
  assert.match(source, /admin_finalize_establishment_purge/);
});

test("La fiche affiche les prix et le quota uniquement s'ils sont configurés", () => {
  const source = lire("src", "components", "abonne-workspace.tsx");
  assert.match(source, /formatPrix\(planTarif\?\.price_monthly\)/);
  assert.match(source, /formatPrix\(planTarif\?\.price_yearly\)/);
  assert.match(source, /formaterQuotaMo/);
});

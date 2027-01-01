// Audit PSR — tests fonctionnels réels STAGING v3 (parcours PSR complet + modules + interventions manager).
// Aucun secret imprimé. Cible verrouillée STAGING uniquement.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const URL_ = process.env.STAGING_URL;
const ANON = process.env.STAGING_ANON_KEY;
const SVC = process.env.STAGING_SERVICE_KEY;
const missing = [!URL_ && "STAGING_URL", !ANON && "STAGING_ANON_KEY", !SVC && "STAGING_SERVICE_KEY"].filter(Boolean);
if (missing.length) throw new Error(`Variables STAGING manquantes : ${missing.join(", ")} — valeur nécessaire depuis le dashboard Supabase (anon/publishable n'est PAS en service_role). Aucune valeur n'est affichée.`);
if (!URL_.includes("yocufscgninxiihwiepa") || URL_.includes("nxmsqqoflskfajqrqddw"))
  throw new Error("Cible non STAGING refusée");

const TS = Date.now().toString(36);
const PFX = `auditpsr.${TS}`;
const EMAIL_DOMAIN = "autodyali-audit.test";
const PW = `Audit!${TS}Aa9`;
const PW2 = `Change!${TS}Qq7`;
const results = [];
let SETUP = { estA: null, estB: null, users: {}, products: {}, employees: {}, createdUsers: [] };
const prefix = `[${TS}]`;
function log(...a) { console.log(prefix, ...a); }
function ok(name, cond, detail = "") { results.push({ name, pass: !!cond, detail }); console.log(cond ? "✓" : "✗", name, detail ? `:: ${detail}` : ""); }

const headersSvc = { apikey: SVC, Authorization: `Bearer ${SVC}`, "Content-Type": "application/json" };
async function svc(path, method = "GET", body, prefer) {
  const h = { ...headersSvc };
  if (prefer) h.Prefer = prefer;
  const r = await fetch(`${URL_}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, data };
}
async function authUser(email, password) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, token: data.access_token, data };
}
async function as(token, path, method = "GET", body, prefer) {
  const h = { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (prefer) h.Prefer = prefer;
  const r = await fetch(`${URL_}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, data };
}
async function rpc(token, name, args) { return as(token, `/rest/v1/rpc/${name}`, "POST", args ?? {}); }
async function createAuthUser(email, password, meta) {
  const r = await svc("/auth/v1/admin/users", "POST", { email, password, email_confirm: true, user_metadata: meta });
  if (r.status >= 300 || !r.data?.id) throw new Error(`createAuthUser ${email} -> ${r.status} ${JSON.stringify(r.data).slice(0,200)}`);
  SETUP.createdUsers.push({ id: r.data.id, email });
  return r.data.id;
}
async function insertRow(table, row) {
  const r = await svc(`/rest/v1/${table}`, "POST", row, "return=representation");
  if (r.status >= 300) throw new Error(`insert ${table} -> ${r.status} ${JSON.stringify(r.data).slice(0,300)}`);
  return Array.isArray(r.data) ? r.data[0] : r.data;
}
function pgpassPassword(ref) {
  const lines = fs.readFileSync(`${process.env.HOME}/.pgpass`, "utf8").split("\n");
  const line = lines.find((l) => l.split(":")[3] === `postgres.${ref}`);
  if (!line) throw new Error("pgpass introuvable");
  return line.split(":").slice(4).join(":");
}
function psqlStaging(sql) {
  const pw = pgpassPassword("yocufscgninxiihwiepa");
  const r = spawnSync("psql", ["--host=aws-0-eu-west-1.pooler.supabase.com", "--port=5432", "--dbname=postgres", "--username=postgres.yocufscgninxiihwiepa", "--no-password", "-v", "ON_ERROR_STOP=1", "-At", "-f", "-"], {
    input: sql, encoding: "utf8", env: { ...process.env, PGPASSWORD: pw },
  });
  if (r.status !== 0) throw new Error(`psql failed: ${(r.stderr || "").replace(pw, "***").slice(0, 600)}`);
  return (r.stdout || "").trim();
}

async function cleanup() {
  if (!SETUP.estA) return;
  const a = `'${SETUP.estA}'`, b = `'${SETUP.estB}'`;
  const sql = `
begin;
create temp table _est on commit drop as select id from public.establishments where id in (${a},${b});
create temp table _uids on commit drop as select id from public.profiles where establishment_id in (select id from _est)
  union select id from auth.users where email like '${PFX}.%@${EMAIL_DOMAIN}';
delete from public.audit_log where establishment_id in (select id from _est) or actor_id in (select id from _uids);
do $do$
begin
  if to_regclass('public.plan_upgrade_requests') is not null then
    execute 'delete from public.plan_upgrade_requests where establishment_id in (select id from _est)';
  end if;
  if to_regclass('public.quota_reservations') is not null then
    execute 'delete from public.quota_reservations where establishment_id in (select id from _est)';
  end if;
  if to_regclass('public.intervention_time_events') is not null then
    execute 'delete from public.intervention_time_events where establishment_id in (select id from _est)';
  end if;
  if to_regclass('public.intervention_items') is not null then
    execute 'delete from public.intervention_items where establishment_id in (select id from _est)';
  end if;
  if to_regclass('public.product_lots') is not null then
    execute 'delete from public.product_lots where establishment_id in (select id from _est)';
  end if;
  if to_regclass('public.invoices') is not null then
    execute 'delete from public.invoices where establishment_id in (select id from _est)';
  end if;
  if to_regclass('public.attendance') is not null then
    execute 'delete from public.attendance where establishment_id in (select id from _est)';
  end if;
end $do$;
delete from public.sale_items where establishment_id in (select id from _est);
delete from public.payments where establishment_id in (select id from _est);
delete from public.stock_movements where establishment_id in (select id from _est);
delete from public.crm_events where lead_id in (select id from public.crm_leads where company like '%${TS}%');
delete from public.crm_leads where company like '%${TS}%';
delete from public.print_jobs where establishment_id in (select id from _est);
delete from public.printer_configs where establishment_id in (select id from _est);
delete from public.product_barcodes where establishment_id in (select id from _est);
delete from public.part_compatibilities where establishment_id in (select id from _est);
delete from public.tire_specs where establishment_id in (select id from _est);
delete from public.quote_items where establishment_id in (select id from _est);
delete from public.quotes where establishment_id in (select id from _est);
delete from public.ticket_messages where ticket_id in (select id from public.support_tickets where establishment_id in (select id from _est));
delete from public.support_tickets where establishment_id in (select id from _est);
delete from public.pre_purchase_events where request_id in (select id from public.pre_purchase_requests where request_key like '${PFX}.%');
delete from public.pre_purchase_requests where request_key like '${PFX}.%';
delete from public.sales where establishment_id in (select id from _est);
delete from public.interventions where establishment_id in (select id from _est);
delete from public.employees where establishment_id in (select id from _est);
delete from public.products where establishment_id in (select id from _est);
delete from public.permissions where establishment_id in (select id from _est);
delete from public.subscriptions where establishment_id in (select id from _est);
delete from auth.identities where user_id in (select id from _uids);
delete from auth.users where id in (select id from _uids);
delete from public.profiles where establishment_id in (select id from _est) or id in (select id from _uids);
delete from public.establishments where id in (${a},${b});
commit;
`;
  psqlStaging(sql);
  const verif = psqlStaging(`
select
 (select count(*) from public.establishments where name like '%${PFX}%'),
 (select count(*) from auth.users where email like '${PFX}.%@${EMAIL_DOMAIN}'),
 (select count(*) from public.profiles where full_name like '%Audit PSR ${TS}%'),
 (select count(*) from public.employees where full_name like '%Audit PSR ${TS}%'),
 (select count(*) from public.products where sku like '%${TS}%'),
 (select count(*) from public.audit_log where payload_json::text like '%${PFX}%'),
 (select count(*) from public.sales where reference like '%${TS}%'),
 (select count(*) from public.interventions where description like '%${TS}%');
`);
  log("Nettoyage vérifié (etabs, users, profils, employes, produits, audit_log, sales, interventions) =", verif.replace(/\n/g, "|"));
  const allZero = verif.split(/\n|\|/).every((v) => v.trim() === "0");
  if (!allZero) throw new Error(`RÉSIDUS DÉTECTÉS: ${verif}`);
}

try {
  // ---------------- SETUP ----------------
  const estA = await insertRow("establishments", {
    name: `Audit PSR A ${TS}`, slug: `audit-psr-a-${TS}`, plan: "gold", is_active: true, currency: "MAD", timezone: "Africa/Casablanca",
  });
  const estB = await insertRow("establishments", {
    name: `Audit PSR B ${TS}`, slug: `audit-psr-b-${TS}`, plan: "silver", is_active: true, currency: "MAD", timezone: "Africa/Casablanca",
  });
  SETUP.estA = estA.id; SETUP.estB = estB.id;
  await insertRow("subscriptions", { establishment_id: estA.id, plan_code: "gold", status: "active" });
  await insertRow("subscriptions", { establishment_id: estB.id, plan_code: "silver", status: "active" });

  const emailMgrA = `${PFX}.mgrA@${EMAIL_DOMAIN}`;
  const emailMgrB = `${PFX}.mgrB@${EMAIL_DOMAIN}`;
  const emailEmpA = `${PFX}.empA@${EMAIL_DOMAIN}`;
  const idMgrA = await createAuthUser(emailMgrA, PW, { full_name: `Audit PSR ${TS} Manager A` });
  const idMgrB = await createAuthUser(emailMgrB, PW, { full_name: `Audit PSR ${TS} Manager B` });
  const idEmpA = await createAuthUser(emailEmpA, PW, { full_name: `Audit PSR ${TS} Employe A` });
  SETUP.users = { idMgrA, idMgrB, idEmpA, emailMgrA, emailMgrB, emailEmpA };
  for (const [id, login, full, est, role] of [
    [idMgrA, emailMgrA, `Audit PSR ${TS} Manager A`, estA.id, "manager"],
    [idMgrB, emailMgrB, `Audit PSR ${TS} Manager B`, estB.id, "manager"],
    [idEmpA, emailEmpA, `Audit PSR ${TS} Employe A`, estA.id, "employee"],
  ]) {
    await insertRow("profiles", { id, full_name: full, login_id: login, establishment_id: est, role, is_active: true, must_change_password: false });
  }
  // Employé A : permissions volontairement limitées à la LECTURE (sauf dashboard/atelier) + stock/pos view-only.
  for (const [featureKey, cv, cc, ce, cd] of [
    ["dashboard", true, false, false, false],
    ["stock", true, false, false, false],
    ["pos", true, false, false, false],
    ["workshop", true, false, false, false],
  ]) {
    await insertRow("permissions", { establishment_id: estA.id, role: "employee", module: featureKey, can_view: cv, can_create: cc, can_edit: ce, can_delete: cd });
  }
  // Manager A a des permissions manager complètes (comme PSR).
  for (const featureKey of ["dashboard", "stock", "catalogue", "pos", "workshop", "clients", "employees"]) {
    await insertRow("permissions", { establishment_id: estA.id, role: "manager", module: featureKey, can_view: true, can_create: true, can_edit: true, can_delete: true });
  }
  const ficheA = await insertRow("employees", { establishment_id: estA.id, profile_id: idEmpA, code: `EMP-${TS}-A`, full_name: `Audit PSR ${TS} Employe A`, job_title: "Employé", weekly_hours: 40, active_permanent: true });
  SETUP.employees.empA = ficheA.id;
  const prodA = await insertRow("products", { establishment_id: estA.id, sku: `AUDIT-${TS}-P1`, name: `Produit Audit ${TS}`, category: "piece", unit: "unite", purchase_price: 50, sale_price: 100, tax_rate: 0, min_stock: 0, stock: 10, is_active: true });
  const prodA2 = await insertRow("products", { establishment_id: estA.id, sku: `AUDIT-${TS}-P2`, name: `Produit Audit 2 ${TS}`, category: "piece", unit: "unite", purchase_price: 30, sale_price: 60, tax_rate: 0, min_stock: 0, stock: 5, is_active: true });
  const prodB = await insertRow("products", { establishment_id: estB.id, sku: `AUDIT-${TS}-B1`, name: `Produit Audit B ${TS}`, category: "piece", unit: "unite", purchase_price: 10, sale_price: 20, tax_rate: 0, min_stock: 0, stock: 5, is_active: true });
  SETUP.products = { prodA: prodA.id, prodA2: prodA2.id, prodB: prodB.id };

  // ---------------- AUTH & PLANS ----------------
  const badLogin = await authUser(emailMgrA, "Mauvais!MotDePasse99");
  ok("Connexion mot de passe erroné refusée", badLogin.status >= 400, `HTTP ${badLogin.status}`);
  const loginMgrA = await authUser(emailMgrA, PW);
  const loginMgrB = await authUser(emailMgrB, PW);
  const loginEmpA = await authUser(emailEmpA, PW);
  ok("Connexion réelle manager A / manager B / employé A", Boolean(loginMgrA.token && loginMgrB.token && loginEmpA.token));
  const tMgrA = loginMgrA.token, tMgrB = loginMgrB.token, tEmpA = loginEmpA.token;
  const profMgrA = await rpc(tMgrA, "get_my_profile");
  ok("get_my_profile manager A = manager", profMgrA.data?.[0]?.role === "manager", JSON.stringify(profMgrA.data?.[0]?.role));
  ok("my_plan manager A = gold", (await rpc(tMgrA, "my_plan")).data === "gold");
  ok("my_plan manager B = silver", (await rpc(tMgrB, "my_plan")).data === "silver");
  const featsA = (await rpc(tMgrA, "my_features")).data ?? [];
  const featsB = (await rpc(tMgrB, "my_features")).data ?? [];
  const keysA = new Set(featsA.filter((f) => f.enabled).map((f) => f.feature_key));
  const keysB = new Set(featsB.filter((f) => f.enabled).map((f) => f.feature_key));
  ok("my_features gold inclut pos/stock/employees/workshop/quotes/ai", ["pos", "stock", "employees", "workshop", "quotes", "ai"].every((k) => keysA.has(k)), `n=${keysA.size}`);
  ok("my_features silver inclut pos/stock/employees/workshop (n>=29) et exclut ai", ["pos", "stock", "employees", "workshop"].every((k) => keysB.has(k)) && !keysB.has("ai"), `n=${keysB.size} ai=${keysB.has("ai")}`);
  ok("has_feature manager A ai=true / manager B ai=false", (await rpc(tMgrA, "has_feature", { p_feature: "ai" })).data === true && (await rpc(tMgrB, "has_feature", { p_feature: "ai" })).data === false);
  // Permissions non seedées à la création SQL (constat) puis synchronisation via RPC
  const permB0 = await rpc(tMgrB, "my_permissions");
  log("Manager B permissions avant sync:", permB0.data?.length);
  const syncB = await rpc(tMgrB, "sync_plan_permissions", { p_establishment_id: estB.id });
  const permB1 = await rpc(tMgrB, "my_permissions");
  ok("sync_plan_permissions silver aligne les permissions manager sur le forfait Staging (23)", syncB.status === 200 && (permB1.data?.length ?? 0) === 23, `HTTP ${syncB.status} n=${permB1.data?.length} sync=${JSON.stringify(syncB.data)}`);
  // Rétrogradation : abonnement expiré => standard (0106), puis restauration.
  await svc(`/rest/v1/subscriptions?establishment_id=eq.${estB.id}&status=eq.active`, "PATCH", { status: "expired" });
  const planDown = await rpc(tMgrB, "my_plan");
  await svc(`/rest/v1/subscriptions?establishment_id=eq.${estB.id}&status=eq.expired`, "PATCH", { status: "active" });
  const planUp = await rpc(tMgrB, "my_plan");
  ok("Rétrogradation plan_effectif (abonnement expiré => standard) puis retour silver", planDown.data === "standard" && planUp.data === "silver", `${planDown.data}/${planUp.data}`);

  // ---------------- ISOLATION INTER-ÉTABLISSEMENTS ----------------
  const rBprodsA = await as(tMgrB, `/rest/v1/products?select=id&establishment_id=eq.${estA.id}`);
  ok("Isolation: manager B ne voit aucun produit de A", rBprodsA.status === 200 && rBprodsA.data.length === 0, `n=${rBprodsA.data?.length}`);
  const rEmpProdB = await as(tEmpA, `/rest/v1/products?select=id&id=eq.${prodB.id}`);
  ok("Isolation: employé A ne voit pas le produit de B", rEmpProdB.status === 200 && rEmpProdB.data.length === 0, `n=${rEmpProdB.data?.length}`);
  const rMgrBpatchA = await as(tMgrB, `/rest/v1/products?id=eq.${prodA.id}`, "PATCH", { sale_price: 777 }, "return=representation");
  const prodAprice = await svc(`/rest/v1/products?select=sale_price&id=eq.${prodA.id}`);
  ok("Isolation: manager B ne peut pas modifier un produit de A", Number(prodAprice.data?.[0]?.sale_price) === 100, `HTTP ${rMgrBpatchA.status} price=${prodAprice.data?.[0]?.sale_price}`);

  // ---------------- SÉCURITÉ EMPLOYÉ (permissions serveur / RLS) ----------------
  const rEmpInsertProd = await as(tEmpA, "/rest/v1/products", "POST", { establishment_id: estA.id, sku: `AUDIT-${TS}-HACK`, name: "Produit pirate", category: "piece", sale_price: 1, purchase_price: 1, stock: 999, tax_rate: 0 }, "return=representation");
  ok("SÉCURITÉ: employé (stock view-only) ne peut PAS créer un produit via REST", rEmpInsertProd.status >= 400 || (Array.isArray(rEmpInsertProd.data) && rEmpInsertProd.data.length === 0), `HTTP ${rEmpInsertProd.status}`);
  if (rEmpInsertProd.status < 300 && rEmpInsertProd.data?.[0]?.id) SETUP.products.hacked = rEmpInsertProd.data[0].id;

  const rEmpPatchProd = await as(tEmpA, `/rest/v1/products?id=eq.${prodA.id}`, "PATCH", { sale_price: 1 }, "return=representation");
  const prodAfterEmpPatch = await svc(`/rest/v1/products?select=sale_price&id=eq.${prodA.id}`);
  ok("SÉCURITÉ: employé (stock view-only) ne peut PAS modifier prix/stock produit via REST", Number(prodAfterEmpPatch.data?.[0]?.sale_price) === 100, `HTTP ${rEmpPatchProd.status} sale_price=${prodAfterEmpPatch.data?.[0]?.sale_price}`);
  if (Number(prodAfterEmpPatch.data?.[0]?.sale_price) !== 100) await svc(`/rest/v1/products?id=eq.${prodA.id}`, "PATCH", { sale_price: 100 });

  const rEmpEstab = await as(tEmpA, `/rest/v1/establishments?id=eq.${estA.id}`, "PATCH", { name: `PIRATE ${TS}` }, "return=representation");
  const estAfterEmp = await svc(`/rest/v1/establishments?select=name&id=eq.${estA.id}`);
  ok("SÉCURITÉ: employé ne peut PAS modifier les paramètres de l'établissement via REST", estAfterEmp.data?.[0]?.name === `Audit PSR A ${TS}`, `HTTP ${rEmpEstab.status} name=${estAfterEmp.data?.[0]?.name}`);
  if (estAfterEmp.data?.[0]?.name !== `Audit PSR A ${TS}`) await svc(`/rest/v1/establishments?id=eq.${estA.id}`, "PATCH", { name: `Audit PSR A ${TS}` });

  const rEmpPlan = await as(tEmpA, `/rest/v1/establishments?id=eq.${estA.id}`, "PATCH", { plan: "silver" }, "return=representation");
  const planAfterEmp = await svc(`/rest/v1/establishments?select=plan&id=eq.${estA.id}`);
  ok("SÉCURITÉ: employé ne peut PAS modifier le forfait (trigger verrou_plan)", planAfterEmp.data?.[0]?.plan === "gold", `HTTP ${rEmpPlan.status} plan=${planAfterEmp.data?.[0]?.plan}`);

  const rEmpEscalade = await as(tEmpA, `/rest/v1/profiles?id=eq.${idEmpA}`, "PATCH", { role: "manager" }, "return=representation");
  const profAfterEsc = await svc(`/rest/v1/profiles?select=role&id=eq.${idEmpA}`);
  ok("SÉCURITÉ: employé ne peut PAS s'auto-promouvoir manager (profiles)", profAfterEsc.data?.[0]?.role === "employee", `HTTP ${rEmpEscalade.status} role=${profAfterEsc.data?.[0]?.role}`);

  const rEmpPerm = await as(tEmpA, `/rest/v1/permissions?establishment_id=eq.${estA.id}&role=eq.employee&module=eq.pos`, "PATCH", { can_create: true }, "return=representation");
  const permAfter = await svc(`/rest/v1/permissions?select=can_create&establishment_id=eq.${estA.id}&role=eq.employee&module=eq.pos`);
  ok("SÉCURITÉ: employé ne peut PAS modifier ses permissions (table permissions)", permAfter.data?.[0]?.can_create === false, `HTTP ${rEmpPerm.status} can_create=${permAfter.data?.[0]?.can_create}`);

  const rEmpMvtHack = await as(tEmpA, "/rest/v1/stock_movements", "POST", { establishment_id: estA.id, product_id: prodA.id, direction: "out", quantity: 999, reference: `HACK-${TS}` }, "return=representation");
  ok("SÉCURITÉ: employé (stock view-only) ne peut PAS insérer un mouvement de stock via REST", rEmpMvtHack.status >= 400 || (Array.isArray(rEmpMvtHack.data) && rEmpMvtHack.data.length === 0), `HTTP ${rEmpMvtHack.status}`);
  const rEmpSaleDirect = await as(tEmpA, "/rest/v1/sales", "POST", { establishment_id: estA.id, reference: `AUDIT-${TS}-HACKSALE`, total: 1, paid_total: 1, status: "paid" }, "return=representation");
  ok("SÉCURITÉ: employé (pos view-only) ne peut PAS forger une vente via REST", rEmpSaleDirect.status >= 400 || (Array.isArray(rEmpSaleDirect.data) && rEmpSaleDirect.data.length === 0), `HTTP ${rEmpSaleDirect.status}`);
  // Nettoyage des éventuelles écritures pirates créées par les failles (avant tests POS)
  if (rEmpSaleDirect.data?.[0]?.id) await svc(`/rest/v1/sales?id=eq.${rEmpSaleDirect.data[0].id}`, "DELETE");
  if (rEmpMvtHack.data?.[0]?.id) await svc(`/rest/v1/stock_movements?id=eq.${rEmpMvtHack.data[0].id}`, "DELETE");
  if (rEmpInsertProd.data?.[0]?.id) await svc(`/rest/v1/products?id=eq.${rEmpInsertProd.data[0].id}`, "DELETE");

  const rEmpDelEstab = await as(tEmpA, `/rest/v1/establishments?id=eq.${estA.id}`, "DELETE", undefined, "return=representation");
  const estAfterDel = await svc(`/rest/v1/establishments?select=id&id=eq.${estA.id}`);
  ok("SÉCURITÉ: employé ne peut PAS supprimer l'établissement", estAfterDel.data?.length === 1, `HTTP ${rEmpDelEstab.status} deleted=${rEmpDelEstab.data?.length ?? 0}`);

  // Chemin positif : un rôle non-manager disposant explicitement des droits stock/pos peut écrire.
  await svc(`/rest/v1/permissions?establishment_id=eq.${estA.id}&role=eq.employee&module=eq.stock`, "PATCH", { can_create: true, can_edit: true });
  await svc(`/rest/v1/permissions?establishment_id=eq.${estA.id}&role=eq.employee&module=eq.pos`, "PATCH", { can_create: true });
  const rEmpProdAllowed = await as(tEmpA, "/rest/v1/products", "POST", { establishment_id: estA.id, sku: `AUDIT-${TS}-EMPOK`, name: `Produit employe autorise ${TS}`, category: "piece", unit: "unite", purchase_price: 10, sale_price: 20, tax_rate: 0, min_stock: 0, stock: 3, is_active: true }, "return=representation");
  const empProdId = rEmpProdAllowed.data?.[0]?.id;
  ok("Permissions granulaires: employé avec stock:create peut créer un produit", rEmpProdAllowed.status === 201 && !!empProdId, `HTTP ${rEmpProdAllowed.status}`);
  if (empProdId) await svc(`/rest/v1/products?id=eq.${empProdId}`, "DELETE");
  const rEmpSaleAllowed = await rpc(tEmpA, "create_pos_sale_v2", {
    p_reference: `AUDIT-${TS}-EMPOKSALE`, p_client_id: null, p_vehicle_id: null, p_work_order_id: null,
    p_items: [{ product_id: prodA2.id, quantity: 1, unit_price: 60, tax_rate: 0, discount: 0, label: "Produit Audit 2" }],
    p_payments: [{ method: "cash", amount: 60 }],
  });
  ok("Permissions granulaires: employé avec pos:create peut créer une vente via RPC", rEmpSaleAllowed.status === 200 && typeof rEmpSaleAllowed.data === "string", `HTTP ${rEmpSaleAllowed.status} ${JSON.stringify(rEmpSaleAllowed.data).slice(0,100)}`);
  if (typeof rEmpSaleAllowed.data === "string") await rpc(tMgrA, "refund_pos_sale", { p_sale_id: rEmpSaleAllowed.data, p_motif: "nettoyage test positif" });
  await svc(`/rest/v1/permissions?establishment_id=eq.${estA.id}&role=eq.employee&module=eq.stock`, "PATCH", { can_create: false, can_edit: false });
  await svc(`/rest/v1/permissions?establishment_id=eq.${estA.id}&role=eq.employee&module=eq.pos`, "PATCH", { can_create: false });

  // ---------------- STOCK ----------------
  const rMgrProd = await as(tMgrA, "/rest/v1/products", "POST", { establishment_id: estA.id, sku: `AUDIT-${TS}-P3`, name: `Produit Audit Mgr ${TS}`, category: "piece", unit: "unite", purchase_price: 30, sale_price: 60, tax_rate: 0, min_stock: 0, stock: 4, is_active: true }, "return=representation");
  ok("Manager crée un article manuellement (REST)", rMgrProd.status === 201 && !!rMgrProd.data?.[0]?.id, `HTTP ${rMgrProd.status}`);
  const prodMgrId = rMgrProd.data?.[0]?.id;
  const rDupProd = await as(tMgrA, "/rest/v1/products", "POST", { establishment_id: estA.id, sku: `AUDIT-${TS}-P3`, name: "Doublon", category: "piece", unit: "unite", stock: 1, is_active: true }, "return=representation");
  ok("Doublon SKU refusé (contrainte unicité)", rDupProd.status >= 400, `HTTP ${rDupProd.status}`);
  const rMvt = await as(tMgrA, "/rest/v1/stock_movements", "POST", { establishment_id: estA.id, product_id: prodMgrId, direction: "in", quantity: 6, reference: `AUDIT-${TS}-ENTREE` }, "return=representation");
  ok("Mouvement d'entrée stock journalisé par manager", rMvt.status === 201 && !!rMvt.data?.[0]?.id, `HTTP ${rMvt.status}`);

  // ---------------- POS ----------------
  // Employé sans permission pos:create => vente refusée
  const rEmpSale = await rpc(tEmpA, "create_pos_sale_v2", {
    p_reference: `AUDIT-${TS}-EMPSALE`, p_client_id: null, p_vehicle_id: null, p_work_order_id: null,
    p_items: [{ product_id: prodA2.id, quantity: 1, unit_price: 60, tax_rate: 0, discount: 0, label: "Produit Audit 2" }],
    p_payments: [{ method: "cash", amount: 60 }],
  });
  const stockA2AfterEmp = await svc(`/rest/v1/products?select=stock&id=eq.${prodA2.id}`);
  ok("SÉCURITÉ: employé SANS droit pos:create ne peut PAS créer de vente via RPC", rEmpSale.status >= 400, `HTTP ${rEmpSale.status} body=${JSON.stringify(rEmpSale.data).slice(0, 120)} stock=${stockA2AfterEmp.data?.[0]?.stock}`);
  // Si la vente pirate a été créée (faille), la rembourser/annuler via manager pour repartir propre.
  const empSaleId = typeof rEmpSale.data === "string" ? rEmpSale.data : null;
  if (empSaleId) await rpc(tMgrA, "refund_pos_sale", { p_sale_id: empSaleId, p_motif: "nettoyage test faille" });

  // Vente manager normale
  const refMgrSale = `AUDIT-${TS}-MGRSALE`;
  const rMgrSale = await rpc(tMgrA, "create_pos_sale_v2", {
    p_reference: refMgrSale, p_client_id: null, p_vehicle_id: null, p_work_order_id: null,
    p_items: [{ product_id: prodA.id, quantity: 2, unit_price: 100, tax_rate: 0, discount: 0, label: "Produit Audit" }],
    p_payments: [{ method: "cash", amount: 200 }],
  });
  const saleId = rMgrSale.data;
  ok("Vente POS manager créée (RPC atomique)", rMgrSale.status === 200 && typeof saleId === "string" && saleId.length > 0, `HTTP ${rMgrSale.status}`);
  const prodAfterSale = await svc(`/rest/v1/products?select=stock&id=eq.${prodA.id}`);
  ok("Vente POS décrémente le stock (10 -> 8)", Number(prodAfterSale.data?.[0]?.stock) === 8, `stock=${prodAfterSale.data?.[0]?.stock}`);
  const saleItems = await svc(`/rest/v1/sale_items?select=id,quantity,unit_price&sale_id=eq.${saleId}`);
  const pays = await svc(`/rest/v1/payments?select=id,amount,method&sale_id=eq.${saleId}`);
  const mvts = await svc(`/rest/v1/stock_movements?select=id,direction,quantity,reference&reference=eq.${encodeURIComponent(refMgrSale)}`);
  ok("Vente POS tracée (sale_items + payment + stock_movement out)", saleItems.data?.length === 1 && Number(pays.data?.[0]?.amount) === 200 && mvts.data?.length === 1 && mvts.data?.[0]?.direction === "out");

  const rDupSale = await rpc(tMgrA, "create_pos_sale_v2", {
    p_reference: refMgrSale, p_client_id: null, p_vehicle_id: null, p_work_order_id: null,
    p_items: [{ product_id: prodA.id, quantity: 1, unit_price: 100, tax_rate: 0, discount: 0, label: "Produit Audit" }],
    p_payments: [{ method: "cash", amount: 100 }],
  });
  const prodAfterDup = await svc(`/rest/v1/products?select=stock&id=eq.${prodA.id}`);
  ok("Double validation même référence refusée (409) et stock inchangé (8)", rDupSale.status >= 400 && Number(prodAfterDup.data?.[0]?.stock) === 8, `HTTP ${rDupSale.status} stock=${prodAfterDup.data?.[0]?.stock}`);

  const rInsuf = await rpc(tMgrA, "create_pos_sale_v2", {
    p_reference: `AUDIT-${TS}-INSUF`, p_client_id: null, p_vehicle_id: null, p_work_order_id: null,
    p_items: [{ product_id: prodA.id, quantity: 999, unit_price: 100, tax_rate: 0, discount: 0, label: "Produit Audit" }],
    p_payments: [{ method: "cash", amount: 100 }],
  });
  const prodAfterInsuf = await svc(`/rest/v1/products?select=stock&id=eq.${prodA.id}`);
  ok("Stock insuffisant refusé (400) et stock inchangé (8)", rInsuf.status >= 400 && Number(prodAfterInsuf.data?.[0]?.stock) === 8, `HTTP ${rInsuf.status} stock=${prodAfterInsuf.data?.[0]?.stock}`);

  // Sécurité B-02 : remboursement / écritures directes employé
  const rEmpRefundRpc = await rpc(tEmpA, "refund_pos_sale", { p_sale_id: saleId, p_motif: "pirate" });
  ok("SÉCURITÉ (B-02): employé refusé sur refund_pos_sale", rEmpRefundRpc.status >= 400, `HTTP ${rEmpRefundRpc.status} ${JSON.stringify(rEmpRefundRpc.data).slice(0, 100)}`);
  const rEmpSaleUpd = await as(tEmpA, `/rest/v1/sales?id=eq.${saleId}`, "PATCH", { status: "refunded" }, "return=representation");
  const saleAfterEmpUpd = await svc(`/rest/v1/sales?select=status&id=eq.${saleId}`);
  ok("SÉCURITÉ (B-02): employé ne peut PAS passer une vente en refunded via REST", saleAfterEmpUpd.data?.[0]?.status === "paid", `HTTP ${rEmpSaleUpd.status} status=${saleAfterEmpUpd.data?.[0]?.status}`);
  const rEmpNegPay = await as(tEmpA, "/rest/v1/payments", "POST", { establishment_id: estA.id, sale_id: saleId, method: "cash", amount: -50 }, "return=representation");
  ok("SÉCURITÉ (B-02): employé ne peut PAS insérer un paiement négatif via REST", rEmpNegPay.status >= 400 || (Array.isArray(rEmpNegPay.data) && rEmpNegPay.data.length === 0), `HTTP ${rEmpNegPay.status}`);
  const mvtsForDel = await svc(`/rest/v1/stock_movements?select=id&reference=eq.${encodeURIComponent(refMgrSale)}`);
  const rEmpDelMvt = await as(tEmpA, `/rest/v1/stock_movements?id=eq.${mvtsForDel.data?.[0]?.id}`, "DELETE", undefined, "return=representation");
  const mvtAfterDel = await svc(`/rest/v1/stock_movements?select=id&id=eq.${mvtsForDel.data?.[0]?.id}`);
  ok("SÉCURITÉ (B-02): employé ne peut PAS supprimer un mouvement de stock", (mvtAfterDel.data?.length ?? 0) === 1, `HTTP ${rEmpDelMvt.status}`);

  // Remboursement manager + double remboursement
  const rRefund = await rpc(tMgrA, "refund_pos_sale", { p_sale_id: saleId, p_motif: "Retour test audit" });
  const prodAfterRefund = await svc(`/rest/v1/products?select=stock&id=eq.${prodA.id}`);
  const saleAfterRefund = await svc(`/rest/v1/sales?select=status,paid_total&id=eq.${saleId}`);
  const retMvt = await svc(`/rest/v1/stock_movements?select=id,direction,quantity,reference&reference=eq.${encodeURIComponent("RET-" + refMgrSale)}`);
  const auditRefund = await svc(`/rest/v1/audit_log?select=id,action&establishment_id=eq.${estA.id}&action=eq.pos_sale_refund`);
  ok("Remboursement manager RPC OK + stock réintégré (8 -> 10)", rRefund.status === 200 && Number(prodAfterRefund.data?.[0]?.stock) === 10, `HTTP ${rRefund.status} stock=${prodAfterRefund.data?.[0]?.stock}`);
  ok("Remboursement tracé (vente refunded, mouvement RET-, audit_log)", saleAfterRefund.data?.[0]?.status === "refunded" && retMvt.data?.length === 1 && auditRefund.data?.length >= 1, `status=${saleAfterRefund.data?.[0]?.status} ret=${retMvt.data?.length} audit=${auditRefund.data?.length}`);
  const rRefund2 = await rpc(tMgrA, "refund_pos_sale", { p_sale_id: saleId, p_motif: "doublon" });
  const prodAfterRefund2 = await svc(`/rest/v1/products?select=stock&id=eq.${prodA.id}`);
  ok("Double remboursement refusé et stock inchangé (10)", rRefund2.status >= 400 && Number(prodAfterRefund2.data?.[0]?.stock) === 10, `HTTP ${rRefund2.status} stock=${prodAfterRefund2.data?.[0]?.stock}`);

  // ---------------- INTERVENTIONS : CYCLE COMPLET ----------------
  const rIntCreate = await rpc(tEmpA, "intervention_create", {
    p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: `Intervention audit PSR ${TS}`,
    p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null,
    p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null,
    p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null,
  });
  const intId = rIntCreate.data?.id ?? rIntCreate.data?.intervention_id;
  ok("Employé (avec fiche) crée une intervention", rIntCreate.status === 200 && !!intId, `HTTP ${rIntCreate.status} ${JSON.stringify(rIntCreate.data).slice(0,160)}`);
  if (intId) {
    const rStart = await rpc(tEmpA, "intervention_timer_start", { p_intervention_id: intId });
    const rPause = await rpc(tEmpA, "intervention_timer_pause", { p_intervention_id: intId });
    const rResume = await rpc(tEmpA, "intervention_timer_resume", { p_intervention_id: intId });
    const rFinish = await rpc(tEmpA, "intervention_timer_finish", { p_intervention_id: intId });
    const intAfterFinish = await svc(`/rest/v1/interventions?select=status,active_seconds,grand_total&id=eq.${intId}`);
    ok("Chronomètre intervention: start -> pause -> resume -> finish (statut terminee)", [rStart, rPause, rResume, rFinish].every((r) => r.status === 200) && intAfterFinish.data?.[0]?.status === "terminee", `status=${intAfterFinish.data?.[0]?.status} t=${intAfterFinish.data?.[0]?.active_seconds}`);
    const rLabor = await rpc(tEmpA, "intervention_set_labor", { p_intervention_id: intId, p_label: "Main d'oeuvre", p_amount: 150, p_tax_rate: 0 });
    ok("Ajout main d'oeuvre à l'intervention", rLabor.status === 200 && rLabor.data?.ok === true, `HTTP ${rLabor.status}`);
    const rSubmit = await rpc(tEmpA, "intervention_submit_to_cashier", { p_intervention_id: intId });
    const intAfterSubmit = await svc(`/rest/v1/interventions?select=status,grand_total&id=eq.${intId}`);
    ok("Soumission intervention employé -> statut a_encaisser", rSubmit.status === 200 && intAfterSubmit.data?.[0]?.status === "a_encaisser", `HTTP ${rSubmit.status} status=${intAfterSubmit.data?.[0]?.status} total=${intAfterSubmit.data?.[0]?.grand_total}`);
    const events = await svc(`/rest/v1/intervention_time_events?select=event_type&intervention_id=eq.${intId}`);
    const eventTypes = new Set((events.data ?? []).map((e) => e.event_type));
    ok("Traçabilité intervention: événements start/pause/resume/finish/submit", ["start", "pause", "resume", "finish", "submit"].every((t) => eventTypes.has(t)), [...eventTypes].join(","));
    const rMgrBViewInt = await as(tMgrB, `/rest/v1/interventions?select=id&id=eq.${intId}`);
    ok("Isolation: manager B ne voit pas l'intervention de A", rMgrBViewInt.status === 200 && rMgrBViewInt.data.length === 0, `n=${rMgrBViewInt.data?.length}`);
    const rMgrBUpdate = await rpc(tMgrB, "intervention_update", {
      p_intervention_id: intId, p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: "pirate",
      p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null,
      p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null,
      p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null,
    });
    ok("Isolation: manager B ne peut pas modifier l'intervention de A", rMgrBUpdate.status >= 400, `HTTP ${rMgrBUpdate.status}`);
  } else {
    ok("Cycle intervention complet", false, "intervention non créée");
  }
  // Intervention 2 : annulation (refus) par employé propriétaire
  const rInt2 = await rpc(tEmpA, "intervention_create", { p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: `Intervention annulation ${TS}`, p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null, p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null, p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null });
  const int2Id = rInt2.data?.id ?? rInt2.data?.intervention_id;
  if (int2Id) {
    const rCancel = await rpc(tMgrA, "intervention_cancel", { p_intervention_id: int2Id, p_reason: "Annulation test audit" });
    const int2After = await svc(`/rest/v1/interventions?select=status&id=eq.${int2Id}`);
    ok("Annulation intervention par manager avec motif (statut annulee)", rCancel.status === 200 && int2After.data?.[0]?.status === "annulee", `HTTP ${rCancel.status} status=${int2After.data?.[0]?.status} body=${JSON.stringify(rCancel.data).slice(0,100)}`);
  } else ok("Annulation intervention", false, "intervention 2 non créée");

  // Workflow interventions manager (alignement Staging/Production) + clôture POS
  const intWorkflow = await rpc(tEmpA, "intervention_create", { p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: `Workflow manager ${TS}`, p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null, p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null, p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null });
  const intWorkflowId = intWorkflow.data?.id ?? intWorkflow.data?.intervention_id;
  ok("Employé crée une intervention (workflow manager)", intWorkflow.status === 200 && !!intWorkflowId, `HTTP ${intWorkflow.status}`);
  if (intWorkflowId) {
    await svc(`/rest/v1/interventions?id=eq.${intWorkflowId}`, "PATCH", { status: "soumise_manager" });
    const rManagerValidate = await rpc(tMgrA, "intervention_manager_validate", { p_intervention_id: intWorkflowId });
    const intWorkflowAfter = await svc(`/rest/v1/interventions?select=status&id=eq.${intWorkflowId}`);
    ok("Manager valide via RPC (soumise_manager -> a_encaisser)", rManagerValidate.status === 200 && intWorkflowAfter.data?.[0]?.status === "a_encaisser", `HTTP ${rManagerValidate.status} ${JSON.stringify(rManagerValidate.data).slice(0,140)}`);
    const rEmpValidate = await rpc(tEmpA, "intervention_manager_validate", { p_intervention_id: intWorkflowId });
    ok("Employé ne peut PAS valider via RPC manager", rEmpValidate.status >= 400, `HTTP ${rEmpValidate.status} ${JSON.stringify(rEmpValidate.data).slice(0,120)}`);
    const rAlreadyValidated = await rpc(tMgrA, "intervention_manager_validate", { p_intervention_id: intWorkflowId });
    ok("Validation double idempotente (déjà a_encaisser)", rAlreadyValidated.status === 200 && rAlreadyValidated.data?.already_validated === true, JSON.stringify(rAlreadyValidated.data).slice(0,120));
    const intRefusal = await rpc(tEmpA, "intervention_create", { p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: `Refus manager ${TS}`, p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null, p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null, p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null });
    const intRefusalId = intRefusal.data?.id ?? intRefusal.data?.intervention_id;
    const rMgrRefuse = intRefusalId ? await rpc(tMgrA, "intervention_manager_refuse", { p_intervention_id: intRefusalId, p_reason: "Refus qualité test" }) : { status: 400, data: null };
    const intRefusalAfter = intRefusalId ? await svc(`/rest/v1/interventions?select=status&id=eq.${intRefusalId}`) : { data: [] };
    ok("Manager refuse avec motif (statut refusee)", rMgrRefuse.status === 200 && intRefusalAfter.data?.[0]?.status === "refusee", `HTTP ${rMgrRefuse.status} ${JSON.stringify(rMgrRefuse.data).slice(0,120)}`);
    const rEmpRefuse = intRefusalId ? await rpc(tEmpA, "intervention_manager_refuse", { p_intervention_id: intRefusalId, p_reason: "x" }) : { status: 400 };
    ok("Employé ne peut PAS refuser via RPC manager", rEmpRefuse.status >= 400, `HTTP ${rEmpRefuse.status}`);
    // Clôture POS : manager encaisse l'intervention A (déjà a_encaisser, main d'œuvre 150)
    if (intId) {
      const rCheckout = await rpc(tMgrA, "pos_checkout_intervention", { p_intervention_id: intId, p_reference: `AUDIT-${TS}-CLOSE`, p_payments: [{ method: "cash", amount: 150 }] });
      const intClosureAfter = await svc(`/rest/v1/interventions?select=status,sale_id&id=eq.${intId}`);
      ok("Clôture POS manager (intervention payee + vente créée)", rCheckout.status === 200 && intClosureAfter.data?.[0]?.status === "payee" && !!rCheckout.data?.sale_id, `HTTP ${rCheckout.status} ${JSON.stringify(rCheckout.data).slice(0,140)} ${intClosureAfter.data?.[0]?.status}`);
      if (rCheckout.data?.sale_id) {
        const saleRow = await svc(`/rest/v1/sales?select=id,status&id=eq.${rCheckout.data.sale_id}`);
        ok("Clôture crédite la vente réelle (paid)", saleRow.data?.[0]?.status === "paid", `status=${saleRow.data?.[0]?.status}`);
      }
    } else {
      ok("Clôture POS manager", false, "intervention principale non créée");
    }
  } else {
    ok("Workflow manager interventions", false, "intervention non créée");
  }

  // ---------------- MODULES : QUOTES (devis) ----------------
  const refQuote = `DEV-${TS}`;
  const rQuoteCreate = await as(tMgrA, "/rest/v1/quotes", "POST", {
    establishment_id: estA.id, reference: refQuote, status: "draft", subtotal: 100, discount: 0, tax_total: 20, total: 120, notes: `Audit PSR ${TS}`, valid_until: null,
  }, "return=representation");
  const quoteId = rQuoteCreate.data?.[0]?.id;
  ok("Manager crée un devis", rQuoteCreate.status === 201 && !!quoteId, `HTTP ${rQuoteCreate.status} ${JSON.stringify(rQuoteCreate.data).slice(0,140)}`);
  if (quoteId) {
    const rItemCreate = await as(tMgrA, "/rest/v1/quote_items", "POST", { establishment_id: estA.id, quote_id: quoteId, product_id: prodA.id, label: "Ligne audit", quantity: 1, unit_price: 100, tax_rate: 20, discount: 0, position: 0 }, "return=representation");
    ok("Manager crée une ligne de devis", rItemCreate.status === 201 && !!rItemCreate.data?.[0]?.id, `HTTP ${rItemCreate.status} ${JSON.stringify(rItemCreate.data).slice(0,140)}`);
    const rQuoteList = await as(tMgrA, `/rest/v1/quotes?select=id&id=eq.${quoteId}`);
    ok("Manager lit son devis", rQuoteList.status === 200 && rQuoteList.data?.length === 1);
    const rEmpQuote = await as(tEmpA, "/rest/v1/quotes", "POST", { establishment_id: estA.id, reference: `DEV-${TS}-HACK`, total: 1, subtotal: 1, tax_total: 0, discount: 0 }, "return=representation");
    ok("Employé sans quotes:create voit le devis produit manquant, mais NON créé", rEmpQuote.status >= 400, `HTTP ${rEmpQuote.status} ${JSON.stringify(rEmpQuote.data).slice(0,100)}`);
  }

  // ---------------- MODULES : PNEUMATIQUES / catalogue / barcode / support / print ----------------
  const sSpec = await as(tMgrA, "/rest/v1/tire_specs", "POST", { establishment_id: estA.id, product_id: prodA.id, fabricant: "Hankook", modele: "Ventus", largeur: 205, hauteur: 55, diametre: 16, indice_charge: 91, indice_vitesse: "V", saison: "4saisons", type_pneu: "tourisme" }, "return=representation");
  ok("Manager crée une spec pneus", sSpec.status === 201 && !!sSpec.data?.[0]?.id, `HTTP ${sSpec.status} ${JSON.stringify(sSpec.data).slice(0,140)}`);
  const sSpecEmp = await as(tEmpA, "/rest/v1/tire_specs", "POST", { establishment_id: estA.id, product_id: prodA.id, fabricant: "Fausse", largeur: 195, hauteur: 65, diametre: 15 }, "return=representation");
  ok("Employé sans tires:create ne peut pas créer une spec pneus", sSpecEmp.status >= 400, `HTTP ${sSpecEmp.status}`);

  const rCatalogRead = await as(tMgrA, "/rest/v1/vehicle_catalog?select=id&limit=5");
  ok("Manager lit le catalogue véhicules (données de référence)", rCatalogRead.status === 200 && (rCatalogRead.data?.length ?? 0) >= 1, `n=${rCatalogRead.data?.length}`);
  const rPartCompat = rCatalogRead.data?.[0] ? await as(tMgrA, "/rest/v1/part_compatibilities", "POST", { establishment_id: estA.id, product_id: prodA.id, vehicle_catalog_id: rCatalogRead.data[0].id, source: "fiche technicien test", verified: false }, "return=representation") : { status: 400, data: null };
  ok("Manager crée une compatibilité pièce/véhicule", rPartCompat.status === 201 && !!rPartCompat.data?.[0]?.id, `HTTP ${rPartCompat.status} ${JSON.stringify(rPartCompat.data).slice(0,140)}`);
  const rPartCompatEmp = rCatalogRead.data?.[0] ? await as(tEmpA, "/rest/v1/part_compatibilities", "POST", { establishment_id: estA.id, product_id: prodA.id, vehicle_catalog_id: rCatalogRead.data[0].id, source: "pirate", verified: false }, "return=representation") : { status: 400 };
  ok("Employé sans catalogue:create ne peut pas créer une compatibilité", rPartCompatEmp.status >= 400, `HTTP ${rPartCompatEmp.status}`);

  const rBarcodeRpc = await rpc(tMgrA, "add_product_barcode", { p_product_id: prodA.id, p_barcode: `BAR-${TS}-1`, p_type: "code128", p_is_primary: false });
  ok("Manager enregistre un code-barres (RPC add_product_barcode)", rBarcodeRpc.status === 200 && (rBarcodeRpc.data?.length ?? 1) >= 1, `HTTP ${rBarcodeRpc.status} ${JSON.stringify(rBarcodeRpc.data).slice(0,140)}`);
  const rBarcodeEmp = await rpc(tEmpA, "add_product_barcode", { p_product_id: prodA.id, p_barcode: `BAR-${TS}-HACK`, p_type: "code128", p_is_primary: false });
  ok("Employé sans barcode:create ne peut PAS créer un code-barres", rBarcodeEmp.status >= 400, `HTTP ${rBarcodeEmp.status} ${JSON.stringify(rBarcodeEmp.data).slice(0,120)}`);
  const rResolve = await rpc(tMgrA, "resolve_product_by_barcode", { p_barcode: `BAR-${TS}-1` });
  ok("RPC resolve_product_by_barcode résout le code créé", rResolve.status === 200 && rResolve.data?.[0]?.product_id === prodA.id, `HTTP ${rResolve.status} ${JSON.stringify(rResolve.data).slice(0,120)}`);

  const rSupport = await as(tMgrA, "/rest/v1/support_tickets", "POST", { establishment_id: estA.id, subject: `Ticket ${TS}`, body: `Sujet test ${TS}`, category: "other", priority: "normal", status: "open", requester_id: null }, "return=representation");
  const supportId = rSupport.data?.[0]?.id;
  ok("Manager ouvre un ticket de support", rSupport.status === 201 && !!supportId, `HTTP ${rSupport.status} ${JSON.stringify(rSupport.data).slice(0,140)}`);
  const rSupportEmp = await as(tEmpA, "/rest/v1/support_tickets", "POST", { establishment_id: estA.id, subject: `HACK ${TS}`, body: "nope", category: "other", priority: "normal" }, "return=representation");
  ok("Employé sans support:create ne peut pas ouvrir un ticket", rSupportEmp.status >= 400, `HTTP ${rSupportEmp.status}`);

  const rPrinter = await as(tMgrA, "/rest/v1/printer_configs", "POST", { establishment_id: estA.id, label: `Caisse ${TS}`, connexion: "navigateur", format: "80mm", copies_par_defaut: 1, langue_defaut: "fr", actif: true }, "return=representation");
  ok("Manager crée une configuration d'imprimante", rPrinter.status === 201 && !!rPrinter.data?.[0]?.id, `HTTP ${rPrinter.status} ${JSON.stringify(rPrinter.data).slice(0,140)}`);
  const rPrinterEmp = await as(tEmpA, "/rest/v1/printer_configs", "POST", { establishment_id: estA.id, label: `Hack ${TS}`, connexion: "navigateur", format: "80mm", copies_par_defaut: 1, langue_defaut: "fr" }, "return=representation");
  ok("Employé sans pos:edit ne peut pas créer une imprimante", rPrinterEmp.status >= 400, `HTTP ${rPrinterEmp.status}`);
  const rPrintJob = await as(tMgrA, "/rest/v1/print_jobs", "POST", { establishment_id: estA.id, document_type: "test", reference: `AUDIT-${TS}-PRINT`, format: "80mm", status: "ok" }, "return=representation");
  ok("Manager enregistre un job d'impression", rPrintJob.status === 201 && !!rPrintJob.data?.[0]?.id, `HTTP ${rPrintJob.status} ${JSON.stringify(rPrintJob.data).slice(0,140)}`);
  const rCountPrints = await rpc(tMgrA, "count_print_jobs", { p_reference: `AUDIT-${TS}-PRINT`, p_document_type: "test" });
  ok("RPC count_print_jobs voit le job", rCountPrints.status === 200 && Number(rCountPrints.data) >= 1, `n=${rCountPrints.data}`);

  // ---------------- FLUX CRÉATION COMPTE EMPLOYÉ (EF) ----------------
  // 0) Employé ne peut pas créer de compte (403)
  const empCreate = await as(tEmpA, "/functions/v1/create-member-account", "POST", {
    full_name: `Audit PSR ${TS} Pirate`, login_id: `${PFX}.pirate@${EMAIL_DOMAIN}`, password: PW, role: "employee", fonction: "employe", phone: null, establishment_id: null,
  });
  ok("SÉCURITÉ: employé ne peut PAS créer de compte via EF (403)", empCreate.status === 403, `HTTP ${empCreate.status}`);
  // 1) Fonction invalide refusée
  const invalidFonction = await as(tMgrA, "/functions/v1/create-member-account", "POST", {
    full_name: `Audit PSR ${TS} Invalide`, login_id: `${PFX}.invalide@${EMAIL_DOMAIN}`, password: PW, role: "employee", fonction: "mecanicien", phone: null, establishment_id: null,
  });
  ok("EF create-member-account refusé pour fonction inconnue", invalidFonction.status >= 400, `HTTP ${invalidFonction.status} ${JSON.stringify(invalidFonction.data).slice(0,120)}`);
  // 2) Création réelle employé (fonction "employe")
  const emailNew = `${PFX}.new@${EMAIL_DOMAIN}`;
  const createEf = await as(tMgrA, "/functions/v1/create-member-account", "POST", {
    full_name: `Audit PSR ${TS} Nouvel Employe`, login_id: emailNew, password: PW2, role: "employee", fonction: "employe", phone: null, establishment_id: null,
  });
  ok("EF create-member-account: manager crée un compte employé", createEf.status === 200 && createEf.data?.ok === true, `HTTP ${createEf.status} ${JSON.stringify(createEf.data).slice(0,200)}`);
  if (createEf.status === 200 && createEf.data?.user_id) {
    const newUid = createEf.data.user_id;
    SETUP.users.newUid = newUid; SETUP.users.emailNew = emailNew;
    SETUP.createdUsers.push({ id: newUid, email: emailNew });
    const profNew = await svc(`/rest/v1/profiles?select=id,role,establishment_id,must_change_password,fonction&id=eq.${newUid}`);
    ok("Compte employé EF: profil créé lié à l'établissement, must_change_password=true", profNew.data?.[0]?.role === "employee" && profNew.data?.[0]?.establishment_id === estA.id && profNew.data?.[0]?.must_change_password === true, JSON.stringify(profNew.data?.[0]));
    const ficheNew = await svc(`/rest/v1/employees?select=id,code,profile_id&profile_id=eq.${newUid}`);
    ok("Compte employé EF: fiche employees liée automatiquement", (ficheNew.data?.length ?? 0) >= 1, `fiches=${ficheNew.data?.length}`);
    const loginNew = await authUser(emailNew, PW2);
    ok("Nouvel employé: connexion avec mot de passe temporaire", !!loginNew.token, `HTTP ${loginNew.status}`);
    if (loginNew.token) {
      const tokenNewTemp = loginNew.token;
      const mustChangeBlock = await rpc(tokenNewTemp, "create_pos_sale_v2", {
        p_reference: `AUDIT-${TS}-FORCED`, p_client_id: null, p_vehicle_id: null, p_work_order_id: null,
        p_items: [{ product_id: prodA2.id, quantity: 1, unit_price: 60, tax_rate: 0, discount: 0, label: "Produit Audit 2" }],
        p_payments: [{ method: "cash", amount: 60 }],
      });
      log("Nouvel employé vente pendant must_change_password:", mustChangeBlock.status, JSON.stringify(mustChangeBlock.data).slice(0, 120));
      const ch = await as(tokenNewTemp, "/functions/v1/secure-update-password", "POST", { password: PW2 + "Zz!" });
      ok("Nouvel employé change son mot de passe via EF secure-update-password", ch.status === 200, `HTTP ${ch.status} ${JSON.stringify(ch.data).slice(0,120)}`);
      const reLogin = await authUser(emailNew, PW2 + "Zz!");
      const tokenNew = reLogin.token;
      ok("Nouvel employé: reconnexion avec nouveau mot de passe", !!tokenNew, `HTTP ${reLogin.status}`);
      if (tokenNew) {
        const rNewInt = await rpc(tokenNew, "intervention_create", { p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: `Intervention nouvel employé ${TS}`, p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null, p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null, p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null });
        ok("Nouvel employé (créé via EF) peut créer une intervention", rNewInt.status === 200 && !String(JSON.stringify(rNewInt.data)).includes("employee_record_missing"), `HTTP ${rNewInt.status} ${JSON.stringify(rNewInt.data).slice(0,180)}`);
        // Isolation propriétaire : nouvel employé tente de modifier l'intervention de employé A
        if (intId) {
          const rOtherUpd = await rpc(tokenNew, "intervention_update", { p_intervention_id: intId, p_client_id: null, p_vehicle_id: null, p_type_intervention: "mecanique", p_description: "pirate", p_arrival_at: null, p_mileage_km: null, p_fuel_level: null, p_customer_complaint: null, p_symptoms: null, p_employee_observations: null, p_diagnosis_text: null, p_requested_work: null, p_performed_work: null, p_vehicle_condition_notes: null, p_accessories_notes: null, p_body_damage_notes: null, p_intervention_category: null });
          ok("Isolation employé: un employé ne peut pas modifier l'intervention d'un collègue", rOtherUpd.status >= 400, `HTTP ${rOtherUpd.status} ${JSON.stringify(rOtherUpd.data).slice(0,120)}`);
        }
      }
    }
  } else {
    ok("Compte employé EF: fiche employees liée automatiquement", false, "création EF échouée");
  }

  // ---------------- QUOTAS (silver: 3 managers / 4 employés) ----------------
  // estB a déjà 1 manager (mgrB). Créer 2 managers => quota 3, puis 4e refusé.
  const mkAcc = async (login, role, fonction) => as(tMgrB, "/functions/v1/create-member-account", "POST", {
    full_name: `Audit PSR ${TS} ${login}`, login_id: `${PFX}.${login}@${EMAIL_DOMAIN}`, password: PW, role, fonction, phone: null, establishment_id: null,
  });
  const qm2 = await mkAcc("qm2", "manager", "manager");
  const qm3 = await mkAcc("qm3", "manager", "manager");
  const qm4 = await mkAcc("qm4", "manager", "manager");
  ok("SÉCURITÉ: manager ne peut PAS créer de compte manager (403 réservé Super Admin)", qm2.status === 403 && qm3.status === 403 && qm4.status === 403, `m2=${qm2.status} m3=${qm3.status} m4=${qm4.status} ${JSON.stringify(qm2.data).slice(0,120)}`);
  const qe = [];
  for (let i = 1; i <= 5; i++) qe.push(await mkAcc(`qe${i}`, "employee", "employe"));
  ok("Quota silver employés: 4 ajouts OK, 5e employé refusé", qe.slice(0, 4).every((r) => r.data?.ok === true) && qe[4].status >= 400, `ok=${qe.filter((r) => r.data?.ok === true).length} last=${qe[4].status} ${JSON.stringify(qe[4].data).slice(0,120)}`);

  // ---------------- ANON / RLS DIRECT ----------------
  const anonProducts = await fetch(`${URL_}/rest/v1/products?select=id&limit=1`, { headers: { apikey: ANON } });
  ok("SÉCURITÉ anon: lecture directe products refusée", anonProducts.status >= 400, `HTTP ${anonProducts.status}`);
  const anonRpc = await fetch(`${URL_}/rest/v1/rpc/admin_delete_member_account`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ p_profile_id: idEmpA }) });
  const anonRpcText = await anonRpc.text();
  ok("SÉCURITÉ anon: appel admin_delete_member_account refusé", anonRpc.status >= 400 || /ACCES_REFUSE|authentification|permission/i.test(anonRpcText), `HTTP ${anonRpc.status} ${anonRpcText.slice(0,120)}`);

  // ---------------- PRE-ACHAT : soumission anon + décision Super Admin ----------------
  const preRequestKey = `${PFX}.pre`;
  const preBody = {
    p_request_key: preRequestKey, p_company_name: `Test ${TS}`, p_legal_name: `SAS Test ${TS}`,
    p_professional_id: null, p_sector: "Services", p_business_type: "Garage", p_address: "1 rue A",
    p_city: "Agadir", p_phone: "+212600000000", p_email: `${PFX}.pre@${EMAIL_DOMAIN}`,
    p_manager_name: `Manager ${TS}`, p_plan_code: "silver", p_period: "mensuel",
    p_desired_users: 3, p_desired_sites: 1, p_desired_modules: ["pos"],
    p_accept_terms: true, p_accept_privacy: true,
  };
  const rAnonPre = await fetch(`${URL_}/rest/v1/rpc/submit_pre_purchase_request`, {
    method: "POST", headers: { apikey: ANON, "Content-Type": "application/json", Authorization: `Bearer ${ANON}` }, body: JSON.stringify(preBody),
  });
  const rAnonPreText = await rAnonPre.text();
  let rAnonPreJson = null; try { rAnonPreJson = JSON.parse(rAnonPreText); } catch { rAnonPreJson = rAnonPreText; }
  ok("Soumission publique pré-achat (RPC, anon)", rAnonPre.status === 200 && (rAnonPreJson?.status === "soumis" || rAnonPreJson?.id), `HTTP ${rAnonPre.status} ${String(rAnonPreText).slice(0,140)}`);
  const rAnonPre2 = await fetch(`${URL_}/rest/v1/rpc/submit_pre_purchase_request`, {
    method: "POST", headers: { apikey: ANON, "Content-Type": "application/json", Authorization: `Bearer ${ANON}` }, body: JSON.stringify(preBody),
  });
  ok("Soumission idempotente (rejeu même clé)", rAnonPre2.status === 200, `HTTP ${rAnonPre2.status}`);
  const preRequestCount = await svc(`/rest/v1/pre_purchase_requests?select=id&request_key=eq.${encodeURIComponent(preRequestKey)}`);
  ok("Une seule demande créée malgré 2 soumissions", preRequestCount.data?.length === 1, `n=${preRequestCount.data?.length}`);

  const emailSaas = `${PFX}.saas@${EMAIL_DOMAIN}`;
  const idSaas = await createAuthUser(emailSaas, PW, { full_name: `Audit PSR ${TS} Super Admin` });
  await insertRow("profiles", { id: idSaas, full_name: `Audit PSR ${TS} Super Admin`, login_id: emailSaas, establishment_id: null, role: "saas_admin", is_active: true, must_change_password: false });
  const loginSaas = await authUser(emailSaas, PW);
  const tSaas = loginSaas.token;
  ok("Connexion Super Admin (audit PSR)", !!tSaas);
  const preRow = preRequestCount.data?.[0];
  if (tSaas && preRow) {
    const rManagerPre = await rpc(tMgrA, "admin_set_pre_purchase_status", { p_request_id: preRow.id, p_status: "en_attente_verification", p_reason: null });
    ok("Manager ne peut PAS modifier un pré-achat (saas_admin requis)", rManagerPre.status >= 400, `HTTP ${rManagerPre.status} ${JSON.stringify(rManagerPre.data).slice(0,120)}`);
    const rSaasPre = await rpc(tSaas, "admin_set_pre_purchase_status", { p_request_id: preRow.id, p_status: "en_attente_verification", p_reason: null });
    ok("Super Admin passe en vérification (en_attente_verification)", rSaasPre.status === 200, `HTTP ${rSaasPre.status} ${JSON.stringify(rSaasPre.data).slice(0,120)}`);
    const rSaasHist = await rpc(tSaas, "admin_get_pre_purchase_history", { p_request_id: preRow.id });
    ok("Super Admin lit l'historique pré-achat (>=1 événement)", rSaasHist.status === 200 && (Array.isArray(rSaasHist.data) ? rSaasHist.data.length : 0) >= 1, `n=${Array.isArray(rSaasHist.data) ? rSaasHist.data.length : 0}`);
  }

  // ---------------- CRM (Super Admin uniquement) ----------------
  const crmCompany = `CRM Test ${TS}`;
  if (tSaas) {
    const rCrmMgr = await as(tMgrA, "/rest/v1/crm_leads", "POST", { company: `HACK ${TS}`, contact_name: "nope", stage: "prospect" }, "return=representation");
    ok("Manager ne peut PAS créer un lead CRM (saas_admin requis)", rCrmMgr.status >= 400, `HTTP ${rCrmMgr.status}`);
    const rCrmLead = await as(tSaas, "/rest/v1/crm_leads", "POST", { company: crmCompany, contact_name: `Contact ${TS}`, stage: "prospect", plan_interest: "silver" }, "return=representation");
    const crmLeadId = rCrmLead.data?.[0]?.id;
    ok("Super Admin crée un lead CRM", rCrmLead.status === 201 && !!crmLeadId, `HTTP ${rCrmLead.status} ${JSON.stringify(rCrmLead.data).slice(0,140)}`);
    if (crmLeadId) {
      const rCrmEvent = await as(tSaas, "/rest/v1/crm_events", "POST", { lead_id: crmLeadId, event_type: "note", body: `Note ${TS}` }, "return=representation");
      ok("Super Admin enregistre un événement CRM", rCrmEvent.status === 201 && !!rCrmEvent.data?.[0]?.id, `HTTP ${rCrmEvent.status} ${JSON.stringify(rCrmEvent.data).slice(0,140)}`);
    }
  }

  // ---------------- HISTORIQUE MANAGER (lecture) ----------------
  const rMgrHistorySales = await as(tMgrA, `/rest/v1/sales?select=id&establishment_id=eq.${estA.id}&limit=10`);
  const rMgrHistoryInter = await as(tMgrA, `/rest/v1/interventions?select=id&establishment_id=eq.${estA.id}&limit=10`);
  ok("Historique Manager: vente/interventions de l'établissement lisibles", rMgrHistorySales.status === 200 && (rMgrHistorySales.data?.length ?? 0) >= 1 && rMgrHistoryInter.status === 200 && (rMgrHistoryInter.data?.length ?? 0) >= 1, `sales=${rMgrHistorySales.data?.length} inter=${rMgrHistoryInter.data?.length}`);

  // ---------------- SYNTHÈSE ----------------
  const passed = results.filter((r) => r.pass).length;
  console.log(`\nRÉSULTAT STAGING: ${passed}/${results.length} PASS`);
  for (const r of results.filter((r) => !r.pass)) console.log("ÉCHEC:", r.name, "::", r.detail);
  fs.writeFileSync("/private/var/folders/rc/5y3hwpmx3356vmp7kjm1nnb80000gn/T/opencode/audit-psr/staging-functional-results-v2.json", JSON.stringify({ ts: TS, passed, total: results.length, results }, null, 2));
} catch (e) {
  console.error("ERREUR TEST:", e?.message || e);
  process.exitCode = 1;
} finally {
  try { await cleanup(); } catch (e) { console.error("ERREUR CLEANUP:", e?.message || e); process.exitCode = 1; }
}

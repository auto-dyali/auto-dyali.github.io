/**
 * AUTO DYALI — Tests fonctionnels réels de l'Edge Function
 * `secure-update-password` sur STAGING (`yocufscgninxiihwiepa` uniquement).
 *
 * Prérequis (variables d'environnement, jamais affichées) :
 *   STAGING_ANON_KEY, STAGING_SERVICE_ROLE_KEY
 *   (via `supabase projects api-keys --remote=yocufscgninxiihwiepa`).
 *
 * Le script crée 2 comptes de test dédiés (préfixe mission.mdp.), vérifie
 * tous les cas (401/405/400/200, règle de mot de passe, champ inconnu,
 * isolation entre comptes, ancien/nouveau mot de passe) puis SUPPRIME les
 * comptes dans `finally`. Aucun secret ni mot de passe n'est affiché.
 *
 * Usage :
 *   STAGING_ANON_KEY=... STAGING_SERVICE_ROLE_KEY=... node scripts/test-secure-update-password-staging.mjs
 */
import assert from "node:assert/strict";

const URL_ = "https://yocufscgninxiihwiepa.supabase.co";
const ANON = process.env.STAGING_ANON_KEY;
const SERVICE = process.env.STAGING_SERVICE_ROLE_KEY;
if (!ANON || !SERVICE) throw new Error("Clés Staging absentes de l'environnement");
if (!URL_.includes("yocufscgninxiihwiepa")) throw new Error("Cible non Staging refusée");

const FN = `${URL_}/functions/v1/secure-update-password`;
const TS = Date.now();
const EMAIL_A = `mission.mdp.a.${TS}@autodyali-e2e.test`;
const EMAIL_B = `mission.mdp.b.${TS}@autodyali-e2e.test`;
const INIT_A = `InitA${TS}!a`;
const INIT_B = `InitB${TS}!b`;
const NEW_A = `NouvA${TS}!a`;
const results = [];
let userA = null;
let userB = null;

function record(name, status, body) {
  results.push({ name, status, body });
  console.log(`[${status}] ${name} :: ${JSON.stringify(body)}`);
}

async function adminCreate(email, password) {
  const r = await fetch(`${URL_}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`create ${email}: HTTP ${r.status} ${JSON.stringify(j)}`);
  return j.user ?? j;
}

async function adminDelete(id) {
  const r = await fetch(`${URL_}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  });
  return r.status;
}

async function login(email, password) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, access_token: j.access_token, error: j.error_code ?? j.error ?? null };
}

async function callFn({ method = "POST", token = null, body, rawBody = null, extraHeaders = {} }) {
  const headers = { apikey: ANON, "Content-Type": "application/json", ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(FN, {
    method,
    headers,
    body: rawBody !== null ? rawBody : body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text.slice(0, 200); }
  return { status: r.status, json, raw: text };
}

function check(name, cond, detail) {
  if (!cond) {
    console.error(`✗ ÉCHEC : ${name} — ${detail}`);
    results.push({ name, failed: true, detail });
    throw new Error(`ÉCHEC ${name}: ${detail}`);
  }
  console.log(`✓ ${name}`);
}

try {
  userA = await adminCreate(EMAIL_A, INIT_A);
  userB = await adminCreate(EMAIL_B, INIT_B);
  console.log(`Comptes de test créés : A=${userA.id ? "ok" : "?"} B=${userB.id ? "ok" : "?"}`);
  assert.ok(userA.id && userB.id);

  const loginA0 = await login(EMAIL_A, INIT_A);
  check("Connexion initiale compte A", loginA0.status === 200 && !!loginA0.access_token, `HTTP ${loginA0.status}`);
  const tokenA = loginA0.access_token;

  const loginB0 = await login(EMAIL_B, INIT_B);
  check("Connexion initiale compte B", loginB0.status === 200 && !!loginB0.access_token, `HTTP ${loginB0.status}`);
  const tokenB = loginB0.access_token;

  // 1) Non authentifié (apikey anon, aucun Bearer)
  {
    const r = await callFn({ body: { password: NEW_A } });
    record("Non authentifié (sans JWT)", r.status, r.json);
    check("Requête non authentifiée refusée (401)", r.status === 401, `HTTP ${r.status} ${r.raw}`);
  }

  // 2) GET avec JWT valide -> 405
  {
    const r = await callFn({ method: "GET", token: tokenA });
    record("Méthode GET authentifiée", r.status, r.json);
    check("GET refusé (405 method)", r.status === 405 && r.json?.code === "method", `HTTP ${r.status} ${r.raw}`);
  }

  // 3) OPTIONS CORS
  {
    const r = await callFn({ method: "OPTIONS" });
    record("Préflight OPTIONS", r.status, r.json);
    check("OPTIONS accepté (200)", r.status === 200, `HTTP ${r.status}`);
  }

  // 4) Token invalide -> 401
  {
    const r = await callFn({ token: "jeton.invalide.xyz", body: { password: NEW_A } });
    record("JWT invalide", r.status, r.json);
    check("JWT invalide refusé (401)", r.status === 401, `HTTP ${r.status} ${r.raw}`);
  }

  // 5) Corps invalides -> 400 payload
  {
    const r = await callFn({ token: tokenA, rawBody: "not-json" });
    record("Corps JSON invalide", r.status, r.json);
    check("JSON invalide refusé (400 payload)", r.status === 400 && r.json?.code === "payload", `HTTP ${r.status} ${r.raw}`);
  }
  {
    const r = await callFn({ token: tokenA, body: {} });
    record("Corps sans password", r.status, r.json);
    check('Corps sans "password" refusé (400 payload)', r.status === 400 && r.json?.code === "payload", `HTTP ${r.status} ${r.raw}`);
  }
  {
    const r = await callFn({ token: tokenA, body: { password: 12345678 } });
    record("password non-chaîne", r.status, r.json);
    check("password non-chaîne refusé (400 payload)", r.status === 400 && r.json?.code === "payload", `HTTP ${r.status} ${r.raw}`);
  }

  // 6) Règle de mot de passe (400 weak_password) — messages exacts
  const weakCases = [
    ["moins de 8 caractères", "Ab1!xyz", "au moins 8 caractères"],
    ["sans majuscule", "abcdefg1!", "une majuscule"],
    ["sans minuscule", "ABCDEFG1!", "une minuscule"],
    ["sans chiffre", "Abcdefgh!", "un chiffre"],
    ["sans caractère spécial", "Abcdefg12", "un caractère spécial"],
  ];
  for (const [label, pwd, expected] of weakCases) {
    const r = await callFn({ token: tokenA, body: { password: pwd } });
    record(`Mot de passe ${label}`, r.status, r.json);
    check(`Refus ${label} (400 weak_password)`, r.status === 400 && r.json?.code === "weak_password" && String(r.json?.error).includes(expected), `HTTP ${r.status} ${r.raw}`);
  }

  // 7) Tentative de ciblage d'un autre compte / champs inconnus -> 400 payload
  for (const extra of [{ user_id: userB.id }, { id: userB.id }, { email: EMAIL_B }, { target_user_id: userB.id }]) {
    const r = await callFn({ token: tokenA, body: { password: NEW_A, ...extra } });
    record(`Champ inconnu ${Object.keys(extra)[0]}`, r.status, r.json);
    check(`Champ inconnu ${Object.keys(extra)[0]} refusé (400 payload)`, r.status === 400 && r.json?.code === "payload", `HTTP ${r.status} ${r.raw}`);
  }

  // Vérifier qu'aucun changement n'a eu lieu après les refus
  {
    const lA = await login(EMAIL_A, INIT_A);
    check("Compte A : ancien mot de passe toujours valide après refus", lA.status === 200, `HTTP ${lA.status}`);
  }

  // 8) Changement valide sur le compte A
  {
    const r = await callFn({ token: tokenA, body: { password: NEW_A } });
    record("Mot de passe conforme accepté", r.status, r.json);
    check("Mot de passe conforme accepté (200 ok)", r.status === 200 && r.json?.ok === true, `HTTP ${r.status} ${r.raw}`);
    const raw = JSON.stringify(r.json);
    check("Réponse ne contient pas le mot de passe", !raw.includes(NEW_A), "mot de passe présent dans la réponse");
  }

  // 9) Ancien mot de passe refusé, nouveau accepté (compte A)
  {
    const old = await login(EMAIL_A, INIT_A);
    record("Connexion compte A avec ancien mot de passe", old.status, { error: old.error });
    check("Ancien mot de passe refusé après changement", old.status !== 200 && !old.access_token, `HTTP ${old.status}`);
    const neu = await login(EMAIL_A, NEW_A);
    record("Connexion compte A avec nouveau mot de passe", neu.status, { ok: neu.status === 200 });
    check("Nouveau mot de passe accepté à la connexion", neu.status === 200 && !!neu.access_token, `HTTP ${neu.status}`);
  }

  // 10) Compte B inchangé (isolation / cible = appelant)
  {
    const bOld = await login(EMAIL_B, INIT_B);
    record("Connexion compte B avec son mot de passe initial", bOld.status, { ok: bOld.status === 200 });
    check("Compte B non modifié par le changement de A", bOld.status === 200 && !!bOld.access_token, `HTTP ${bOld.status}`);
    const bCross = await login(EMAIL_B, NEW_A);
    check("Mot de passe de A inutilisable pour B", bCross.status !== 200, `HTTP ${bCross.status}`);
  }

  // 11) Compte B peut changer son propre mot de passe avec son JWT
  {
    const NEW_B = `NouvB${TS}!b`;
    const r = await callFn({ token: tokenB, body: { password: NEW_B } });
    record("Compte B change son propre mot de passe", r.status, r.json);
    check("Changement propre de B accepté (200 ok)", r.status === 200 && r.json?.ok === true, `HTTP ${r.status} ${r.raw}`);
    const bNew = await login(EMAIL_B, NEW_B);
    check("B : connexion avec nouveau mot de passe", bNew.status === 200 && !!bNew.access_token, `HTTP ${bNew.status}`);
  }

  // 12) Réponse d'erreur structurée sans fuite
  for (const r of results) {
    if (r.body && typeof r.body === "object") {
      const s = JSON.stringify(r.body);
      if (s.includes(NEW_A) || s.includes(INIT_A) || s.includes(INIT_B)) {
        throw new Error("Fuite de mot de passe détectée dans une réponse");
      }
    }
  }
  console.log("✓ Aucune fuite de mot de passe dans les réponses");

  console.log(`\nTOTAL SCÉNARIOS : ${results.length} entrées enregistrées — TOUS PASSÉS`);
} finally {
  for (const [label, u] of [["A", userA], ["B", userB]]) {
    if (u?.id) {
      const st = await adminDelete(u.id);
      console.log(`Nettoyage compte ${label} : HTTP ${st}`);
    }
  }
}

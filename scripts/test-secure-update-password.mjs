/**
 * Mission finalisation blocage `secure-update-password` — tests structurels
 * (aucun runtime Deno disponible dans cet environnement ; le code est
 * vérifié statiquement contre le contrat attendu).
 *
 * Couvre :
 *   1. la règle de mot de passe du EF = règle de référence (8 + 4 classes) ;
 *   2. le corps JSON autorisé = uniquement { password } ;
 *   3. l'identité cible = JWT de l'appelant (aucune cible depuis le corps) ;
 *   4. pas de mot de passe journalisé ni renvoyé ;
 *   5. erreurs HTTP attendues (401/405/400/500) ;
 *   6. ordre : authentification (getUser) avant validation de la règle ;
 *   7. les pages /changer-mot-de-passe/ et /mot-de-passe-traite/ n'utilisent
 *      plus `auth.updateUser` et invoquent l'Edge Function avec { password } ;
 *   8. la protection `admin_complete_password_change` est conservée ;
 *   9. le helper `readFunctionError` existe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REGLE_MOT_DE_PASSE, MOT_DE_PASSE_MIN } from "../src/lib/mot-de-passe.ts";

const lire = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ef = lire("supabase/functions/secure-update-password/index.ts");
const pageChange = lire("src/app/changer-mot-de-passe/page.tsx");
const pageTraite = lire("src/app/mot-de-passe-traite/page.tsx");
const helper = lire("src/lib/fonctions-edge.ts");

test("EF : la règle de mot de passe est la règle de référence (8 + majuscule + minuscule + chiffre + spécial)", () => {
  assert.equal(MOT_DE_PASSE_MIN, 8);
  assert.equal(REGLE_MOT_DE_PASSE.source, "^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^A-Za-z0-9]).{8,}$");
  // Le EF duplique la règle : contrôles par classe de caractères.
  assert.match(ef, /password\.length < 8/);
  assert.ok(ef.includes("/[A-Z]/"));
  assert.ok(ef.includes("/[a-z]/"));
  assert.ok(ef.includes("/\\d/"));
  assert.ok(ef.includes("/[^A-Za-z0-9]/"));
});

test("EF : le corps JSON autorisé est strictement { password }", () => {
  assert.match(ef, /'Champ "password" \(chaîne\) requis\.'/);
  assert.match(ef, /Champ inconnu refusé/);
  assert.match(ef, /if \(cle !== "password"\)/);
});

test("EF : l'identité cible est celle du JWT de l'appelant (aucune cible depuis le corps)", () => {
  const m = ef.match(/updateUserById\(\s*([^,)]+)/);
  assert.ok(m, "updateUserById doit exister");
  assert.equal(m[1].trim(), "userData.user.id");
});

test("EF : pas de mot de passe journalisé ni renvoyé", () => {
  assert.doesNotMatch(ef, /console\.log/);
  assert.match(ef, /return json\(200, \{ ok: true \}\);/);
});

test("EF : erreurs HTTP attendues (401 / 405 / 400 weak_password / 500)", () => {
  assert.match(ef, /fail\(401, "auth"/);
  assert.match(ef, /fail\(405, "method"/);
  assert.match(ef, /fail\(400, "weak_password"/);
  assert.match(ef, /fail\(500, "server"/);
  assert.match(ef, /fail\(500, "update"/);
  assert.match(ef, /fail\(400, "payload"/);
});

test("EF : authentification (getUser) avant validation de la règle", () => {
  const iAuth = ef.indexOf("auth.getUser()");
  const iRegle = ef.indexOf("validatePassword(body.password)");
  assert.ok(iAuth > -1 && iRegle > -1, "les deux appels doivent exister");
  assert.ok(iAuth < iRegle, "401 (session) doit primer sur 400 (mot de passe faible)");
});

test("Pages : plus de auth.updateUser pour le mot de passe (contournement supprimé)", () => {
  assert.ok(!/auth\.updateUser\(\{ password/.test(pageChange));
  assert.ok(!/auth\.updateUser\(\{ password/.test(pageTraite));
});

test("Pages : elles invoquent l'Edge Function secure-update-password avec body { password }", () => {
  assert.ok(pageChange.includes('supabase.functions.invoke("secure-update-password"'));
  assert.ok(pageChange.includes("body: { password: motDePasse },"));
  assert.ok(pageTraite.includes('supabase.functions.invoke("secure-update-password"'));
  assert.ok(pageTraite.includes("body: { password: nouveauMotDePasse },"));
});

test("Page /changer-mot-de-passe : admin_complete_password_change est conservé", () => {
  assert.ok(pageChange.includes("admin_complete_password_change"));
});

test("Helper readFunctionError est disponible pour lire les erreurs Edge Function", () => {
  assert.ok(helper.includes("export async function readFunctionError"));
  assert.ok(helper.includes("context?.json"));
});

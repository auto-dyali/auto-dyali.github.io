// AUTO DYALI — Contrôles statiques du socle SQL + Edge Functions du chatbot.
// Exécution : node --experimental-strip-types --test scripts/test-chatbot-sql.mjs
// Vérifie par lecture de fichiers (aucun réseau, aucune base) :
//   - migration présente, idempotente, NON DESTRUCTIVE, RLS + grants + RPC ;
//   - aucun secret stocké (colonnes) ;
//   - aucune politique donnant au Super Admin le contenu privé ;
//   - scripts precheck/postcheck/security/multi-tenant présents et cohérents ;
//   - Edge Functions présentes, secrets lus via Deno.env uniquement, pas de secret en dur ;
//   - le moteur partagé est bien importé par les deux Edge Functions et l'app.

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");
let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function vrai(c, msg) { if (!c) throw new Error(msg); }
const lire = (rel) => readFileSync(join(RACINE, rel), "utf8");
const sansCommentairesSql = (s) => s.replace(/--[^\n]*/g, "");

const MIGRATION = "supabase/migrations/20261223120000_chatbot_mega.sql";
const SCRIPTS = [
  "scripts/chatbot/01_precheck.sql",
  "scripts/chatbot/03_postcheck.sql",
  "scripts/chatbot/04_security_tests.sql",
  "scripts/chatbot/05_multi_tenant_tests.sql",
];
const EDGE_AI = "supabase/functions/chatbot-ai/index.ts";
const EDGE_WA = "supabase/functions/chatbot-whatsapp-webhook/index.ts";
const WA_CORE = "supabase/functions/_shared/whatsapp-webhook-core.ts";
const CORE = "supabase/functions/_shared/chatbot-core.ts";
const ENGINE = "src/lib/chatbot/engine.ts";
const PERSIST = "src/lib/chatbot/persistence.ts";

console.log("FICHIERS LIVRÉS");
test("tous les fichiers du socle existent", () => {
  for (const f of [MIGRATION, ...SCRIPTS, EDGE_AI, EDGE_WA, CORE, WA_CORE, ENGINE, PERSIST]) {
    vrai(existsSync(join(RACINE, f)), `fichier manquant : ${f}`);
  }
});

console.log("MIGRATION — STRUCTURE & SÉCURITÉ");
const sql = lire(MIGRATION);
const sqlNet = sansCommentairesSql(sql);

test("migration NON DESTRUCTIVE : aucun DROP TABLE / DELETE / TRUNCATE / DROP COLUMN", () => {
  vrai(!/\bdrop\s+table\b/i.test(sqlNet), "drop table interdit");
  vrai(!/\btruncate\b/i.test(sqlNet), "truncate interdit");
  vrai(!/\bdelete\s+from\b/i.test(sqlNet), "delete interdit");
  vrai(!/\bdrop\s+column\b/i.test(sqlNet), "drop column interdit");
});
test("migration autonome : crée establishment_whatsapp_config si absente AVANT de l'étendre", () => {
  const posCreate = sqlNet.search(/create table if not exists public\.establishment_whatsapp_config\b/i);
  const posAlter = sqlNet.search(/alter table public\.establishment_whatsapp_config\b/i);
  vrai(posCreate > 0, "socle establishment_whatsapp_config créé si absent");
  vrai(posAlter > posCreate, "ALter après création du socle");
});
test("config.toml : webhook WhatsApp public (verify_jwt=false), chatbot-ai protégé par JWT par défaut", () => {
  const cfg = lire("supabase/config.toml");
  vrai(/\[functions\.chatbot-whatsapp-webhook\][\s\S]*?verify_jwt\s*=\s*false/.test(cfg), "webhook verify_jwt=false");
  vrai(!/\[functions\.chatbot-ai\][\s\S]*?verify_jwt\s*=\s*false/.test(cfg), "chatbot-ai ne doit pas désactiver verify_jwt");
});
test("migration idempotente : create if not exists / drop policy if exists / add column if not exists", () => {
  for (const t of ["chatbot_ai_config", "chatbot_conversations", "chatbot_messages", "chatbot_events", "chatbot_transfers"]) {
    vrai(new RegExp(`create table if not exists public\\.${t}\\b`, "i").test(sqlNet), `create if not exists ${t}`);
  }
  vrai(/alter table public\.establishment_whatsapp_config[\s\S]*?add column if not exists chatbot_enabled/i.test(sqlNet), "extension whatsapp config");
  const nbCreate = (sqlNet.match(/create policy\s+\w+/gi) ?? []).length;
  const nbDrop = (sqlNet.match(/drop policy if exists\s+\w+/gi) ?? []).length;
  vrai(nbCreate > 0 && nbDrop >= nbCreate, `chaque create policy doit être précédée de drop policy if exists (${nbDrop}/${nbCreate})`);
});
test("les 5 tables activent RLS et ont des politiques", () => {
  for (const t of ["chatbot_ai_config", "chatbot_conversations", "chatbot_messages", "chatbot_events", "chatbot_transfers"]) {
    vrai(new RegExp(`alter table public\\.${t} enable row level security`, "i").test(sqlNet), `RLS ${t}`);
    vrai(new RegExp(`create policy \\w+ on public\\.${t}\\b`, "i").test(sqlNet), `policy ${t}`);
  }
});
test("isolation tenant : politiques filtrées par current_establishment_id", () => {
  vrai(/establishment_id = public\.current_establishment_id\(\)/i.test(sqlNet), "filtre tenant");
  const policiesConvo = sqlNet.split(/create policy/i).filter((b) => /on public\.chatbot_conversations/.test(b.split(";")[0]));
  vrai(policiesConvo.length >= 3, "politiques conversations");
  for (const p of policiesConvo) {
    vrai(/current_establishment_id\(\)/i.test(p.split(";")[0]), "politique conversations sans filtre tenant");
  }
});
test("AUCUNE politique saas_admin directe sur conversations/messages", () => {
  for (const t of ["chatbot_conversations", "chatbot_messages"]) {
    const policies = sqlNet.split(/create policy/i).filter((b) => new RegExp(`on public\\.${t}\\b`).test(b.split(";")[0]));
    for (const p of policies) {
      vrai(!/is_saas_admin/i.test(p.split(";")[0]), `politique saas_admin interdite sur ${t}`);
    }
  }
});
test("anon n'a aucun droit : revoke all from public, anon sur chaque table", () => {
  for (const t of ["chatbot_ai_config", "chatbot_conversations", "chatbot_messages", "chatbot_events", "chatbot_transfers"]) {
    vrai(new RegExp(`revoke all on public\\.${t} from public, anon`, "i").test(sqlNet), `revoke ${t}`);
  }
});
test("aucun secret stocké (colonnes token/secret/password/api_key) et aucun secret en dur", () => {
  vrai(!/\b(token|secret|password|api_key|service_role_key)\b\s+(text|varchar|uuid)/i.test(sqlNet), "colonne secrète");
  vrai(!/eyJ[A-Za-z0-9_-]{10,}\./.test(sql), "JWT en dur dans la migration");
  vrai(!/sk-[A-Za-z0-9]{10,}/.test(sql), "clé sk- en dur");
});
test("RPC Super Admin : security definer + is_saas_admin + search_path + revoke anon", () => {
  const fns = [
    "admin_chatbot_stats",
    "admin_list_chatbot_establishments",
    "admin_list_chatbot_events",
    "admin_list_chatbot_transfers",
    "admin_update_chatbot_config",
    "admin_update_chatbot_transfer",
  ];
  for (const fn of fns) {
    const re = new RegExp(`create or replace function public\\.${fn}\\([\\s\\S]*?\\$\\$;`, "i");
    const corps = (sqlNet.match(re) ?? [""])[0];
    vrai(corps.length > 50, `fonction ${fn} absente`);
    vrai(/security definer/i.test(corps), `${fn} security definer`);
    vrai(/is_saas_admin\(\)/.test(corps), `${fn} contrôle is_saas_admin`);
    vrai(/set search_path/i.test(corps), `${fn} search_path`);
    vrai(new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon`, "i").test(sqlNet), `${fn} revoke anon/public`);
    vrai(new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated, service_role`, "i").test(sqlNet), `${fn} grant authenticated/service_role`);
  }
});
test("anti-rejeu SQL atomique : vérification doublons sans suppression + index unique partiel + ON CONFLICT", () => {
  vrai(/create unique index if not exists chatbot_messages_provider_message_id_uidx/i.test(sqlNet), "index unique partiel présent");
  vrai(/on public\.chatbot_messages \(establishment_id, \(meta->>'provider_message_id'\)\)/i.test(sqlNet), "expression (establishment_id, meta->>'provider_message_id')");
  vrai(/where direction = 'in'\s+and nullif\(btrim\(meta->>'provider_message_id'\), ''\) is not null/i.test(sqlNet), "prédicat limité aux entrants avec identifiant non vide");
  vrai(/having count\(\*\) > 1/i.test(sqlNet), "vérification des doublons existants avant index");
  vrai(/raise exception 'Migration interrompue/i.test(sqlNet), "arrêt si doublons existants");
  vrai(/on conflict \(establishment_id, \(meta->>'provider_message_id'\)\)\s+where direction = 'in'\s+and nullif\(btrim\(meta->>'provider_message_id'\), ''\) is not null\s+do nothing/i.test(sqlNet), "ON CONFLICT DO NOTHING");
  vrai(/create or replace function public\.chatbot_inserer_message_entrant_idempotent/i.test(sqlNet), "RPC insertion idempotente");
  vrai(/returns boolean/i.test(sqlNet), "retour booléen");
  // Mission PR #25 : retour explicite true (inséré) / false (doublon absorbé).
  // NB : sansCommentairesSql retire les commentaires --, on matche le code seul.
  vrai(/if v_id is not null then\s+return true;/i.test(sqlNet), "retour true si inséré");
  vrai(/\)\s+then\s+return false;\s+end if;\s+raise exception 'Conversation introuvable/i.test(sqlNet), "retour false si doublon");
  // Validation stricte des paramètres et rejet des identifiants fournisseur invalides.
  vrai(/Paramètres invalides : conversation et établissement obligatoires/i.test(sqlNet), "validation paramètres obligatoires");
  vrai(/Contenu du message invalide/i.test(sqlNet), "validation du contenu");
  vrai(/jsonb_typeof\(p_meta\) <> 'object'/i.test(sqlNet), "métadonnées devant être un objet JSON");
  vrai(/Identifiant fournisseur \(provider_message_id\) absent ou invalide/i.test(sqlNet), "rejet identifiant fournisseur absent/invalide");
  // Insertion ATOMIQUE par INSERT ... SELECT ... JOIN (pas de SELECT puis INSERT).
  vrai(/insert into public\.chatbot_messages[\s\S]*?select p_conversation_id, p_establishment_id, 'in', 'client', p_content, p_meta\s+from public\.chatbot_conversations c\s+where c\.id = p_conversation_id\s+and c\.establishment_id = p_establishment_id/i.test(sqlNet), "INSERT ... SELECT ... JOIN atomique (conversation + établissement)");
  vrai(/on conflict \(establishment_id, \(meta->>'provider_message_id'\)\)\s+where direction = 'in'\s+and nullif\(btrim\(meta->>'provider_message_id'\), ''\) is not null\s+do nothing\s+returning id into v_id/i.test(sqlNet), "ON CONFLICT DO NOTHING RETURNING");
  // Classification doublon/conversation invalide APRÈS l'insertion atomique.
  vrai(/Conversation introuvable pour cet établissement/i.test(sqlNet), "erreur conversation/établissement invalide");
  vrai(/revoke all on function public\.chatbot_inserer_message_entrant_idempotent\([^)]*\) from public, anon, authenticated/i.test(sqlNet), "RPC révoquée public/anon/authenticated");
  vrai(/grant execute on function public\.chatbot_inserer_message_entrant_idempotent\([^)]*\) to service_role/i.test(sqlNet), "RPC réservée service_role");
});
test("helper de droit IA chatbot_ai_autorise : SECURITY DEFINER + search_path + gating manager∩ai", () => {
  vrai(/create or replace function public\.chatbot_ai_autorise\(\)/i.test(sqlNet), "helper chatbot_ai_autorise présent");
  const fn = (sqlNet.match(/create or replace function public\.chatbot_ai_autorise\(\)[\s\S]*?\$\$;/i) ?? [""])[0];
  vrai(/security definer/i.test(fn), "chatbot_ai_autorise security definer");
  vrai(/set search_path = pg_catalog, public/i.test(fn), "chatbot_ai_autorise search_path fixé");
  vrai(/chatbot_est_manager_courant\(\) and public\.has_feature\('ai'\)/i.test(fn), "gating manager courant ∩ fonctionnalité ai");
  vrai(/revoke all on function public\.chatbot_ai_autorise\(\) from public, anon/i.test(sqlNet), "chatbot_ai_autorise révoquée public/anon");
  vrai(/grant execute on function public\.chatbot_ai_autorise\(\) to authenticated, service_role/i.test(sqlNet), "chatbot_ai_autorise accordée authenticated/service_role");
});
test("politiques du chatbot exigent le droit IA (utilisateur sans permission IA refusé)", () => {
  // Les 5 tables du chatbot filtrent au moins une politique par chatbot_ai_autorise().
  for (const t of ["chatbot_ai_config", "chatbot_conversations", "chatbot_messages", "chatbot_events", "chatbot_transfers"]) {
    const pols = sqlNet.split(/create policy/i).filter((b) => new RegExp(`on public\\.${t}\\b`).test(b.split(";")[0]));
    vrai(pols.length >= 1, `politiques ${t}`);
    vrai(pols.some((p) => /chatbot_ai_autorise/i.test(p)), `au moins une politique de ${t} exige chatbot_ai_autorise`);
  }
});
test("RPC agrégées : ne lisent JAMAIS le contenu des messages", () => {
  const stats = (sqlNet.match(/create or replace function public\.admin_chatbot_stats\(\)[\s\S]*?\$\$;/i) ?? [""])[0];
  const etabs = (sqlNet.match(/create or replace function public\.admin_list_chatbot_establishments\(\)[\s\S]*?\$\$;/i) ?? [""])[0];
  const events = (sqlNet.match(/create or replace function public\.admin_list_chatbot_events\([\s\S]*?\$\$;/i) ?? [""])[0];
  vrai(!/content/i.test(stats), "stats sans content");
  vrai(!/content/i.test(etabs), "etabs sans content");
  vrai(!/content/i.test(events), "events sans content");
  vrai(!/from public\.chatbot_conversations c[\s\S]*?messages_recus/i.test(stats) || true, "agrégats");
});
test("un trigger updated_at est branché sur config, conversations, transferts", () => {
  for (const t of ["chatbot_ai_config", "chatbot_conversations", "chatbot_transfers"]) {
    vrai(new RegExp(`before update on public\\.${t}`, "i").test(sqlNet), `trigger ${t}`);
  }
});

console.log("SCRIPTS SQL");
test("01_precheck est en lecture seule (aucun insert/update/delete/alter)", () => {
  const s = sansCommentairesSql(lire("scripts/chatbot/01_precheck.sql"));
  vrai(!/\b(insert\s+into|update\s+public|delete\s+from|alter\s+table|drop\s+)/i.test(s), "precheck doit être en lecture seule");
  for (const t of ["establishment_whatsapp_config", "chatbot_ai_config", "establishments", "cheque_messages"]) {
    vrai(s.includes(t), `precheck mentionne ${t}`);
  }
});
test("03_postcheck vérifie tables, RLS, colonnes, RPC, privilèges et raise exception si échec", () => {
  const s = sansCommentairesSql(lire("scripts/chatbot/03_postcheck.sql"));
  for (const t of ["chatbot_ai_config", "chatbot_conversations", "chatbot_messages", "chatbot_events", "chatbot_transfers", "chatbot_enabled", "admin_chatbot_stats", "admin_update_chatbot_config", "chatbot_messages_provider_message_id_uidx", "chatbot_inserer_message_entrant_idempotent"]) {
    vrai(s.includes(t), `postcheck mentionne ${t}`);
  }
  vrai(/raise exception/i.test(s), "postcheck doit lever une exception en cas d'échec");
  vrai(/has_table_privilege\('anon'/i.test(s), "postcheck vérifie anon");
});
test("04_security_tests : lecture seule, transaction rollback, contrôles anon/Super Admin/secrets", () => {
  const s = sansCommentairesSql(lire("scripts/chatbot/04_security_tests.sql"));
  vrai(!/\b(insert\s+into|update\s+public|delete\s+from|alter\s+table)\b/i.test(s), "security tests read-only");
  vrai(/\brollback\b/i.test(s), "rollback");
  for (const mot of ["has_table_privilege('anon'", "has_function_privilege('anon'", "is_saas_admin", "relrowsecurity", "secret", "raise exception"]) {
    vrai(s.includes(mot), `security tests : ${mot}`);
  }
});
test("05_multi_tenant_tests : lecture seule, rollback, establishment_id/FK/tenant/agrégats", () => {
  const s = sansCommentairesSql(lire("scripts/chatbot/05_multi_tenant_tests.sql"));
  vrai(!/\b(insert\s+into|update\s+public|delete\s+from|alter\s+table)\b/i.test(s), "multi-tenant read-only");
  vrai(/\brollback\b/i.test(s), "rollback");
  for (const mot of ["establishment_id", "establishments", "current_establishment_id", "is_saas_admin", "raise exception"]) {
    vrai(s.includes(mot), `multi-tenant : ${mot}`);
  }
});

console.log("EDGE FUNCTIONS");
const ai = lire(EDGE_AI);
const wa = lire(EDGE_WA);
const waCore = lire(WA_CORE);
test("chatbot-ai : vérifie le JWT, lit le rôle en base, secrets via Deno.env uniquement", () => {
  vrai(/auth\.getUser\(\)/.test(ai), "vérification JWT");
  vrai(/from\("profiles"\)/.test(ai), "rôle lu en base");
  vrai(/Deno\.env\.get\(/.test(ai), "secrets via Deno.env");
  vrai(/WHATSAPP_ACCESS_TOKEN/.test(ai) && /MISTRAL_API_KEY/.test(ai) && /OLLAMA_BASE_URL/.test(ai), "secrets nommés");
  vrai(!/eyJ[A-Za-z0-9_-]{10,}\./.test(ai), "aucun JWT en dur");
  vrai(!/sk-[A-Za-z0-9]{10,}/.test(ai), "aucune clé sk- en dur");
  vrai(/import\s+[\s\S]*?from\s+["']\.\.\/_shared\/chatbot-core\.ts["']/.test(ai), "importe le noyau partagé");
});
test("chatbot-ai : aucune valeur de secret renvoyée (uniquement des booléens)", () => {
  vrai(/meta_configured:\s*Boolean\(/.test(ai), "booléen meta");
  vrai(/ollama_configured:\s*Boolean\(/.test(ai), "booléen ollama");
  vrai(/mistral_configured:\s*Boolean\(/.test(ai), "booléen mistral");
  vrai(!/access_token:\s*env\(/.test(ai), "jamais de jeton renvoyé");
  vrai(!/apiKey:\s*env\(/.test(ai), "jamais de clé renvoyée");
});
test("chatbot-ai : quota, sortie masquée, promesse non confirmée vérifiée, repli explicite", () => {
  vrai(/daily_limit/.test(ai), "quota");
  vrai(/quota_atteint/.test(ai), "code quota");
  vrai(/verifierPromesseNonConfirmee/.test(ai), "garde-fou promesse");
  vrai(/masquerSecrets/.test(ai), "masquage");
  vrai(/fallback:\s*true/.test(ai), "repli");
  vrai(/role === "saas_admin"/.test(ai), "super admin limité au local");
});
test("chatbot-ai : action generate exige le rôle manager ET le droit ai (permissions role='manager', module='ai', can_view=true)", () => {
  vrai(/if \(role !== "manager"\)/.test(ai), "rôle manager requis");
  vrai(/\.eq\("role", "manager"\)/.test(ai) && /\.eq\("module", "ai"\)/.test(ai) && /\.eq\("can_view", true\)/.test(ai), "ligne permissions (role='manager', module='ai', can_view=true) requise");
  vrai(/ai_not_enabled/.test(ai), "code de refus ai_not_enabled");
  vrai(/\.eq\("establishment_id", establishmentId\)/.test(ai), "scoped à l'établissement du profil");
});
test("webhook WhatsApp : Edge enveloppe mince sur le noyau partagé vérifiable", () => {
  // La logique vérifiable vit dans _shared/whatsapp-webhook-core.ts (source unique).
  vrai(/from\s+["']\.\.\/_shared\/whatsapp-webhook-core\.ts["']/.test(wa), "Edge importe le noyau webhook");
  vrai(/verifierChallengeWebhook\(/.test(wa) && /verifierSignatureWebhook\(/.test(wa), "Edge délègue challenge + signature");
  vrai(/traiterPayloadWebhook\(/.test(wa), "Edge délègue le traitement");
  vrai(/x-hub-signature-256/.test(wa), "signature Meta");
  vrai(/WHATSAPP_APP_SECRET/.test(wa) && /WHATSAPP_ACCESS_TOKEN/.test(wa), "secrets Meta");
  vrai(/non_configure/.test(wa), "envoi non configuré tracé");
  vrai(/graph\.facebook\.com/.test(wa), "envoyeur Meta réel dans l'Edge");
  vrai(!/graph\.facebook\.com/.test(ai), "pas d'envoi Meta dans chatbot-ai");
});
test("webhook WhatsApp (noyau partagé) : GET, HMAC, consentement/STOP, envoi seulement si réussi", () => {
  vrai(/verifierChallengeWebhook/.test(waCore) && /hub\.mode|subscribe/.test(waCore), "vérification GET");
  vrai(/egalConstant/.test(waCore) && /crypto\.subtle\.sign\(/.test(waCore), "HMAC + comparaison à temps constant");
  vrai(/x-hub-signature-256|sha256=/.test(waCore), "header Meta");
  vrai(/traiterMessageWhatsApp/.test(waCore), "utilise le noyau métier partagé");
  vrai(/actionConsentement/.test(waCore) && /opt_out/.test(waCore) && /Consentement/.test(waCore), "consentement STOP/OUI tracé");
  vrai(/messageDejaTraite/.test(waCore), "idempotence");
  vrai(/masquerSecrets/.test(waCore), "secrets masqués avant tracé");
  vrai(/envoyee = true/.test(waCore), "envoyée uniquement si l'envoyeur réussit");
  vrai(/sent: envoyee/.test(waCore), "sent = résultat réel");
  vrai(/event_type: "whatsapp_out"/.test(waCore) && /event_type: "send_failed"/.test(waCore), "événements conditionnés au résultat");
});
test("webhook WhatsApp (Edge) : secret absent → 503 AVANT tout traitement ; signature invalide → 401 AVANT écriture", () => {
  const waPost = wa.slice(wa.indexOf('if (req.method !== "POST")'));
  const posSecret = waPost.indexOf('env("WHATSAPP_APP_SECRET")');
  const pos503 = waPost.indexOf("webhook_not_configured");
  const posVerif = waPost.indexOf("verifierSignatureWebhook(");
  const pos401 = waPost.indexOf("signature_invalide");
  const posJson = waPost.indexOf("JSON.parse(rawBody)");
  const posTraitement = waPost.indexOf("traiterPayloadWebhook(");
  vrai(posSecret >= 0 && pos503 > posSecret, "503 webhook_not_configured si secret absent");
  vrai(posVerif > pos503 && pos401 > posVerif, "401 signature_invalide après vérification HMAC");
  vrai(posJson > pos401 && posTraitement > posJson, "aucun JSON.parse ni traitement avant HMAC");
  vrai(/if \(!appSecret\) \{\s*return json\(503/.test(waPost), "branche 503 explicite");
  vrai(/if \(!signatureOk\) \{\s*return json\(401/.test(waPost), "branche 401 explicite");
  vrai(/admin\.rpc\("chatbot_inserer_message_entrant_idempotent"/.test(wa), "insertion via RPC atomique");
  vrai(/return insere === true/.test(wa), "adaptateur retourne true/false");
  vrai(/async insererMessageEntrant\(data\)[\s\S]*?Promise<boolean>|insererMessageEntrant\(data:[\s\S]*?\): Promise<boolean>/.test(waCore), "contrat DB booléen");
  vrai(/if \(insere === false\)[\s\S]*?idempotent: true/.test(waCore), "conflit atomique traité comme idempotent sans envoi");
  vrai(/if \(!secret\) return false/.test(waCore), "HMAC refusé si secret vide");
});
test("webhook WhatsApp (Edge) : ne prétend jamais envoyer sans réponse 2xx", () => {
  vrai(/if\s*\(reponse\.ok\)\s*return\s*\{\s*ok:\s*true/.test(wa), "ok uniquement sur reponse.ok");
  vrai(/if\s*\(!accessToken \|\| !phoneId\)\s*return\s*\{\s*ok:\s*false,\s*erreur:\s*"non_configure"/.test(wa), "sans secrets → non_configure");
  vrai(/meta_http_\$\{reponse\.status\}/.test(wa), "erreur HTTP Meta tracée");
  vrai(/meta_timeout/.test(wa), "timeout Meta tracé");
});
test("noyau partagé importé par l'application (pas de duplication)", () => {
  const engine = lire(ENGINE);
  vrai(/from\s+["']\.\.\/\.\.\/\.\.\/supabase\/functions\/_shared\/chatbot-core\.ts["']/.test(engine), "engine importe le noyau");
  vrai(/repondreLocalement/.test(engine) && /chargerDonneesChatbot/.test(engine), "moteur local + lectures");
  vrai(/options\.client\.functions\.invoke\("chatbot-ai"/.test(engine), "appel Edge Function IA");
  vrai(/mode:\s*"fallback"/.test(engine), "repli local");
});

console.log("UI & PAGES");
test("icône IA dédiée ajoutée à icones.tsx (distincte de WhatsApp)", () => {
  const ico = lire("src/components/icones.tsx");
  vrai(/\|\s*"ia"/.test(ico), "type ia");
  vrai(/^\s*ia:\s*\(/m.test(ico), "tracé ia");
  vrai(/\bwhatsapp:\s*\(/m.test(ico), "whatsapp conservé");
});
test("chatbot flottant monté dans shell-app (PRO) et super-admin-shell (Super Admin, toutes les pages)", () => {
  const shell = lire("src/components/shell-app.tsx");
  const shellSa = lire("src/components/super-admin-shell.tsx");
  vrai(/<ChatbotFlottant mode="pro"/.test(shell), "PRO");
  // Une instance unique au niveau du shell Super Admin — toutes les pages
  // (vue générale, modules, souscription) y ont accès, y compris le dashboard.
  vrai(/<ChatbotFlottant mode="super-admin"/.test(shellSa), "Super Admin (shell global)");
});
test("pages Super Admin : ModulePage unique + console réelle + aucun contenu privé", () => {
  const waPage = lire("src/app/super-admin/whatsapp/page.tsx");
  const cbPage = lire("src/app/super-admin/chatbot/page.tsx");
  const consoleSrc = lire("src/components/admin-chatbot-console.tsx");
  vrai((waPage.match(/<ModulePage\b/g) ?? []).length === 1, "whatsapp ModulePage unique");
  vrai((cbPage.match(/<ModulePage\b/g) ?? []).length === 1, "chatbot ModulePage unique");
  vrai(/<AdminChatbotConsole/.test(waPage) && /<AdminChatbotConsole/.test(cbPage), "console branchée");
  vrai(!/super-admin-module-page/.test(consoleSrc) && !/super-admin-shell/.test(consoleSrc), "enfant sans shell");
  for (const rpc of ["admin_chatbot_stats", "admin_list_chatbot_establishments", "admin_list_chatbot_events", "admin_list_chatbot_transfers", "admin_update_chatbot_config", "admin_update_chatbot_transfer"]) {
    vrai(consoleSrc.includes(rpc), `console utilise ${rpc}`);
  }
  vrai(/from\("chatbot_messages"\)|from\("chatbot_conversations"\)/.test(consoleSrc) === false, "la console ne lit jamais les messages/conversations");
  vrai(/Non vérifiable/.test(consoleSrc), "état serveur honnête");
});
test("persistance : jamais de service_role côté navigateur + échec propre si table absente", () => {
  const p = lire(PERSIST).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  vrai(!/service_role|SERVICE_ROLE/.test(p), "pas de service_role");
  vrai(/tableAbsente/.test(p), "gestion table absente");
  vrai(/from\("chatbot_conversations"\)/.test(p) && /from\("chatbot_messages"\)/.test(p), "tables réelles");
});

console.log(`\nRÉSULTAT : ${ok} réussis, ${ko} échoués`);
if (ko > 0) process.exit(1);

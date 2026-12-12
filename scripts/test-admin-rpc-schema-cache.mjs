#!/usr/bin/env node
/**
 * AUTO DYALI — Preuve du CACHE SCHÉMA PostgREST (lecture seule).
 *
 * POURQUOI CE SCRIPT EXISTE
 * ------------------------
 * PostgREST ne « voit » une fonction que lorsque son SCHÉMA CACHE est à
 * jour. Une RPC parfaitement créée en base mais absente du cache renvoie
 * `404 PGRST202 — Could not find the function … in the schema cache` : c'est
 * exactement le symptôme « erreurs de schéma » que le chantier devait
 * vérifier sur les écrans Super Admin.
 *
 * La présence de la fonction dans `pg_proc` ne prouve donc RIEN pour
 * l'interface : il faut interroger l'API elle-même.
 *
 * MÉTHODE
 * -------
 * On appelle l'API REST avec la clé PUBLISHABLE (clé anonyme, sans
 * session). Les fonctions testées sont soit en lecture seule, soit
 * Security Definer qui vérifient `is_saas_admin()` AVANT toute écriture :
 * sans session Super Admin, elles s'arrêtent sur « Accès refusé ». La
 * réponse prouve alors deux choses à la fois :
 *
 *   • la fonction EST dans le cache schéma (sinon : PGRST202) ;
 *   • elle s'exécute réellement (sinon : erreur de résolution).
 *
 * AUCUNE DONNÉE N'EST MODIFIÉE. AUCUN COMPTE N'EST CRÉÉ.
 *
 * Usage :
 *   node scripts/test-admin-rpc-schema-cache.mjs
 *   node scripts/test-admin-rpc-schema-cache.mjs --out=preuve.json
 */
import { writeFileSync } from "node:fs";

const JSON_OUT = process.argv.slice(2).find((a) => a.startsWith("--out="))?.slice(6) ?? "";

/** Clés PUBLISHABLE (donc publiques) documentées dans le dépôt. */
const ENVIRONNEMENTS = [
  {
    nom: "Staging",
    url: "https://yocufscgninxiihwiepa.supabase.co",
    cle: "sb_publishable_SkPOqfTxZ1drLBK8sxu83Q_6yr0OB7d",
  },
  {
    nom: "Production",
    url: "https://nxmsqqoflskfajqrqddw.supabase.co",
    cle: "sb_publishable_ugGsts0KUOh1VBmYAla5hA_ZXNjZ4bT",
  },
];

/** Identifiant volontairement inexistant : aucun établissement réel n'est visé. */
const UUID_ABSENT = "00000000-0000-0000-0000-000000000000";

/**
 * Appels reproduisant EXACTEMENT les arguments de l'interface
 * (`src/components/abonne-workspace.tsx`), vérifiés au préalable contre
 * `proargnames` par `scripts/test-super-admin-actions-local.mjs`.
 */
const SONDES = [
  {
    rpc: "admin_get_abonne_details",
    args: { p_id: UUID_ABSENT },
    attendu: "consultation de la fiche abonné",
  },
  {
    rpc: "admin_update_establishment",
    args: {
      p_id: UUID_ABSENT,
      p_name: "SONDE",
      p_legal_name: "SONDE",
      p_slug: "sonde-lecture-seule",
      p_activity_type: "SONDE",
      p_address: "SONDE",
      p_city: "SONDE",
      p_region: "SONDE",
      p_phone: "SONDE",
      p_email: "sonde@example.invalid",
      p_notes: "SONDE",
      p_professional_id: "SONDE",
      p_country: "MA",
      p_legal_info: "SONDE",
      p_fiscal_info: "SONDE",
      p_admin_info: "SONDE",
      p_dossier_state: "SONDE",
      p_complementary_contacts: "SONDE",
    },
    attendu: "enregistrement établissement (18 paramètres)",
  },
  {
    rpc: "admin_set_permissions",
    args: { p_establishment_id: UUID_ABSENT, p_role: "manager", p_permissions: [] },
    attendu: "droits du Manager (3 paramètres)",
  },
  {
    rpc: "admin_update_manager",
    args: {
      p_profile_id: UUID_ABSENT,
      p_full_name: "SONDE",
      p_login_id: "sonde",
      p_phone: "SONDE",
      p_is_active: true,
      p_email: "sonde@example.invalid",
    },
    attendu: "édition du Manager",
  },
  {
    rpc: "admin_set_subscription",
    args: {
      p_establishment_id: UUID_ABSENT,
      p_plan: "standard",
      p_paid_months: 1,
      p_trial_days: 0,
      p_start_date: "2026-01-01",
    },
    attendu: "abonnement (5 paramètres)",
  },
  {
    rpc: "admin_set_establishment_status",
    args: { p_establishment_id: UUID_ABSENT, p_active: false },
    attendu: "suspension / réactivation",
  },
  {
    rpc: "admin_renew_subscription",
    args: { p_establishment_id: UUID_ABSENT, p_months: 12 },
    attendu: "renouvellement d'abonnement",
  },
  {
    rpc: "establishment_storage_status",
    args: { p_establishment_id: UUID_ABSENT },
    attendu: "quota de stockage affiché dans la fiche",
  },
];

let ok = 0;
let ko = 0;
const echecs = [];
const preuves = [];

/**
 * Classifie la réponse de l'API.
 *
 * Point clé : PostgREST ne répond `PGRST202 — Could not find the function`
 * que si la fonction est ABSENTE du cache schéma. Toute autre erreur
 * signifie au contraire qu'il l'a RÉSOLUE :
 *
 *   • 42501 « permission denied for function X » → résolue, mais le rôle
 *     `anon` n'a pas le privilège EXECUTE (les RPC sont accordées à
 *     `authenticated`). PostgREST a pourtant trouvé la fonction exacte ;
 *   • P0001 « Accès refusé » → résolue ET exécutée, l'autorisation interne
 *     a bloqué (Super Admin absent) ;
 *   • 200 → résolue ET exécutée.
 */
function classer(http, corps) {
  const code = corps?.code ?? "";
  const message = String(corps?.message ?? corps?.hint ?? corps ?? "");
  if (code === "PGRST202" || /Could not find the function/i.test(message)) {
    return { etat: "absente", detail: `${code || "PGRST"} — ${message.slice(0, 140)}` };
  }
  if (http === 200) {
    return { etat: "resolue", detail: "HTTP 200 — exécutée" };
  }
  if (code === "42501" && /permission denied for function/i.test(message)) {
    return {
      etat: "resolue",
      detail: `HTTP 401 — 42501 « permission denied for function » (résolue dans le cache ; EXECUTE réservé à 'authenticated')`,
    };
  }
  if (/acc[eè]s refus|ACCES_REFUSE/i.test(message)) {
    return { etat: "resolue", detail: `${http} — ${code || "P0001"} « Accès refusé » (résolue et exécutée, autorisation bloquée)` };
  }
  if (http === 404) {
    return { etat: "absente", detail: `HTTP 404 — ${message.slice(0, 140)}` };
  }
  if (http === 400 || http === 401 || http === 403) {
    return {
      etat: "resolue",
      detail: `${http} — ${code || "?"} ${message.slice(0, 120)} (résolue : erreur métier, pas PGRST202)`,
    };
  }
  return { etat: "indéterminé", detail: `HTTP ${http} — ${code || "?"} ${message.slice(0, 140)}` };
}

async function sonder(env, sonde) {
  const debut = Date.now();
  let http = 0;
  let corps = null;
  let erreurReseau = "";
  try {
    const reponse = await fetch(`${env.url}/rest/v1/rpc/${sonde.rpc}`, {
      method: "POST",
      headers: {
        apikey: env.cle,
        Authorization: `Bearer ${env.cle}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(sonde.args),
      signal: AbortSignal.timeout(30_000),
    });
    http = reponse.status;
    const texte = await reponse.text();
    try {
      corps = JSON.parse(texte);
    } catch {
      corps = { message: texte.slice(0, 200) };
    }
  } catch (e) {
    erreurReseau = String(e?.message ?? e);
  }
  const ms = Date.now() - debut;
  if (erreurReseau) {
    return { etat: "indéterminé", detail: `erreur réseau : ${erreurReseau}`, http: 0, ms };
  }
  const verdict = classer(http, corps);
  return { ...verdict, http, ms, code: corps?.code ?? "" };
}

for (const env of ENVIRONNEMENTS) {
  console.log(`\n=== ${env.nom} — ${env.url} ===`);
  for (const sonde of SONDES) {
    const r = await sonder(env, sonde);
    const libelle = `${sonde.rpc} — ${sonde.attendu}`;
    if (r.etat === "resolue") {
      ok++;
      console.log(`  ✓ ${libelle} — ${r.detail} (${r.ms} ms)`);
    } else {
      ko++;
      echecs.push(`${env.nom} / ${sonde.rpc} : ${r.detail}`);
      console.log(`  ✗ ${libelle} — ${r.detail} (${r.ms} ms)`);
    }
    preuves.push({ environnement: env.nom, rpc: sonde.rpc, attendu: sonde.attendu, ...r });
  }
}

/* --- Contrôle négatif : une signature absente doit être refusée par l'API --- */
console.log("\n=== Contrôle négatif (la sonde doit détecter une absence) ===");
for (const env of ENVIRONNEMENTS) {
  const r = await sonder(env, {
    rpc: "admin_fonction_inexistante_test_2026",
    args: { p_id: UUID_ABSENT },
    attendu: "contrôle négatif",
  });
  const attendu = r.etat === "absente";
  if (attendu) {
    ok++;
    console.log(`  ✓ ${env.nom} : une RPC inexistante est bien signalée absente — ${r.detail}`);
  } else {
    ko++;
    echecs.push(`${env.nom} : le contrôle négatif n'a pas détecté l'absence (${r.detail})`);
    console.log(`  ✗ ${env.nom} : le contrôle négatif n'a pas détecté l'absence — ${r.detail}`);
  }
  preuves.push({ environnement: env.nom, rpc: "admin_fonction_inexistante_test_2026", attendu: "contrôle négatif", ...r });
}

console.log(`\n=== VERDICT : ${ok} contrôle(s) OK, ${ko} échec(s) ===`);
if (echecs.length) {
  console.log("Échecs :");
  for (const e of echecs) console.log(`  - ${e}`);
}
if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({ date: new Date().toISOString(), mode: "lecture seule (clé publishable, aucune session)", ok, ko, echecs, preuves }, null, 2), "utf8");
  console.log(`Preuve écrite : ${JSON_OUT}`);
}
process.exit(ko === 0 ? 0 : 1);

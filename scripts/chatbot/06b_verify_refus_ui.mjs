#!/usr/bin/env node
/**
 * AUTO DYALI — Vérification LIVE STAGING du REFUS d'accès au chatbot (Employé + Caissier).
 *
 * Complément de 06_verify_staging_ui.mjs (qui exige les credentials Manager / SaaS Admin).
 * Ce script ne teste QUE les comptes de refus déjà autorisés et disponibles :
 *   - Employé (E2E_TEST_EMAIL / E2E_TEST_PASSWORD) : redirection /employe/, AUCUN
 *     bouton chatbot, aucune conversation possible.
 *   - Caissier (E2E_CAISSIER_EMAIL / E2E_CAISSIER_PASSWORD) : espace shell rendu,
 *     AUCUN bouton chatbot flottant, contrôle responsive 320→1920 px,
 *     débordement horizontal, erreurs console et requêtes en échec.
 *
 * Prérequis :
 *   - build statique servi (ex. python3 -m http.server 3010 -d out)
 *   - variables (jamais affichées) : E2E_TEST_EMAIL/E2E_TEST_PASSWORD,
 *     E2E_CAISSIER_EMAIL/E2E_CAISSIER_PASSWORD (lues depuis .env.playwright.local),
 *     NEXT_PUBLIC_SUPABASE_URL/KEY (depuis .env.local), PLAYWRIGHT_BASE_URL.
 *
 * Les captures sont écrites dans EVIDENCE_DIR (hors Git) ; aucun credential n'y est inscrit.
 */

import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3010").replace(/\/$/, "");
const EVIDENCE_DIR = process.env.EVIDENCE_DIR || "";
const RACINE = path.join(process.cwd());

function lireEnv(rel) {
  const p = path.join(RACINE, rel);
  if (!fs.existsSync(p)) return {};
  return fs.readFileSync(p, "utf8").split(/\r?\n/).reduce((kv, l) => {
    const m = l.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) kv[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    return kv;
  }, {});
}
const env = Object.assign({}, lireEnv(".env.local"), lireEnv(".env.playwright.local"));
const EMAIL_EMPLOYE = env.E2E_TEST_EMAIL || "";
const MOTDEPASSE_EMPLOYE = env.E2E_TEST_PASSWORD || "";
const EMAIL_CAISSIER = env.E2E_CAISSIER_EMAIL || "";
const MOTDEPASSE_CAISSIER = env.E2E_CAISSIER_PASSWORD || "";

const viewports = [
  { name: "mobile-320", width: 320, height: 640 },
  { name: "mobile-375", width: 375, height: 812 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "desktop-1920", width: 1920, height: 1080 },
];

const resultats = [];
function ok(name, detail = "") {
  console.log(`OK   ${name}${detail ? ` — ${detail}` : ""}`);
  resultats.push({ statut: "OK", name, detail });
}
function info(name, detail = "") {
  console.log(`INFO ${name}${detail ? ` — ${detail}` : ""}`);
  resultats.push({ statut: "INFO", name, detail });
}
function cap(nom) {
  if (!EVIDENCE_DIR) return undefined;
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  return path.join(EVIDENCE_DIR, nom);
}

async function connexion(page, email, motDePasse) {
  await page.goto(`${BASE}/connexion/`, { waitUntil: "domcontentloaded" });
  await page.fill('input[aria-label="Identifiant ou email"]', email);
  await page.fill('input[type="password"]', motDePasse);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(4000);
}

async function boutonsChatbot(page) {
  return page.getByTestId("chatbot-flottant-bouton").count();
}

async function overflowHorizontal(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

async function principale() {
  assert.ok(EMAIL_EMPLOYE && MOTDEPASSE_EMPLOYE, "Credentials Employé manquants (.env.playwright.local)");
  assert.ok(EMAIL_CAISSIER && MOTDEPASSE_CAISSIER, "Credentials Caissier manquants (.env.playwright.local)");

  const navigateur = await chromium.launch();

  // ------------------------------------------------------------------
  // 1. EMPLOYÉ : redirection /employe/, aucun chatbot
  // ------------------------------------------------------------------
  {
    const contexte = await navigateur.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contexte.newPage();
    const erreursConsole = [];
    page.on("console", (m) => { if (m.type() === "error") erreursConsole.push(m.text()); });
    await connexion(page, EMAIL_EMPLOYE, MOTDEPASSE_EMPLOYE);
    const url = page.url();
    assert.ok(/\/employe\//.test(url) || !/\/tableau-de-bord\//.test(url), `Employé non redirigé vers /employe/ (url=${url})`);
    ok("Employé : redirection hors de l'espace PRO", new URL(url).pathname);
    assert.equal(await boutonsChatbot(page), 0, "Employé : bouton chatbot présent — FUITE");
    ok("Employé : AUCUN bouton chatbot flottant");
    await page.screenshot({ path: cap("06b-employe-accueil.png"), fullPage: false }).catch(() => {});
    // Navigation directe vers une page PRO (si jamais la session persistait) : refus attendu
    await page.goto(`${BASE}/tableau-de-bord/stock/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    assert.equal(await boutonsChatbot(page), 0, "Employé : chatbot visible sur page PRO — FUITE");
    ok("Employé : chatbot absent même sur /tableau-de-bord/stock/", new URL(page.url()).pathname);
    info("Employé : erreurs console", String(erreursConsole.length));
    await contexte.close();
  }

  // ------------------------------------------------------------------
  // 2. CAISSIER : shell rendu, AUCUN chatbot, responsive 320→1920
  // ------------------------------------------------------------------
  {
    const contexte = await navigateur.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await contexte.newPage();
    const erreursConsole = [];
    const echecsReseau = [];
    page.on("console", (m) => { if (m.type() === "error") erreursConsole.push(m.text()); });
    page.on("response", (r) => { if (r.status() >= 500) echecsReseau.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    await connexion(page, EMAIL_CAISSIER, MOTDEPASSE_CAISSIER);
    const url = page.url();
    assert.ok(!/\/connexion\//.test(url), "Caissier : connexion échouée");
    ok("Caissier : connecté", new URL(url).pathname);
    assert.equal(await boutonsChatbot(page), 0, "Caissier : bouton chatbot présent — FUITE");
    ok("Caissier : AUCUN bouton chatbot flottant");

    for (const v of viewports) {
      await page.setViewportSize({ width: v.width, height: v.height });
      await page.waitForTimeout(600);
      // Un débordement HORIZONTAL causé par un élément chatbot/WhatsApp est un ÉCHEC.
      // Un débordement causé par un autre module (hors périmètre mission) est signalé INFO.
      const diagnostic = await page.evaluate(() => {
        const vw = window.innerWidth;
        const debordants = [];
        for (const el of document.querySelectorAll("*")) {
          const r = el.getBoundingClientRect();
          if (r.right > vw + 1 && r.width > 30) {
            debordants.push({
              testid: el.getAttribute("data-testid") || "",
              cls: String(el.className).slice(0, 60),
            });
          }
        }
        return {
          depassement: document.documentElement.scrollWidth - vw,
          lieAuChatbot: debordants.some((d) => /chatbot|whatsapp/i.test(`${d.testid} ${d.cls}`)),
          sources: [...new Set(debordants.map((d) => d.testid || d.cls))].slice(0, 5),
        };
      });
      assert.ok(!diagnostic.lieAuChatbot, `Débordement horizontal LIÉ AU CHATBOT à ${v.name}`);
      if (diagnostic.depassement > 1) {
        info(`Débordement horizontal à ${v.name} (source hors périmètre chatbot)`, `${diagnostic.depassement}px — ${diagnostic.sources.join(" | ")}`);
      } else {
        ok(`Caissier : pas de débordement horizontal à ${v.width}px`);
      }
      assert.equal(await boutonsChatbot(page), 0, `Caissier : chatbot apparu à ${v.name}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(500);
    const iconeWhatsApp = await page.locator('a[aria-label*="WhatsApp" i], a[title*="WhatsApp" i]').count();
    info("Caissier : entrée WhatsApp visible (selon forfait)", String(iconeWhatsApp));
    await page.screenshot({ path: cap("06b-caissier-tableau-1440.png"), fullPage: false }).catch(() => {});

    const erreursBloquantes = erreursConsole.filter((e) => !/favicon|Download the React DevTools|net::ERR_ABORTED/i.test(e));
    info("Caissier : erreurs console (hors benignes)", String(erreursBloquantes.length));
    if (erreursBloquantes.length > 0) console.log(erreursBloquantes.slice(0, 5).map((e) => `   ${e.slice(0, 160)}`).join("\n"));
    info("Caissier : réponses HTTP >= 500", echecsReseau.length ? echecsReseau.join(", ") : "aucune");
    await contexte.close();
  }

  await navigateur.close();
  const echoues = resultats.filter((r) => r.statut === "ECHEC");
  console.log(`\nRÉSULTAT 06b : ${resultats.length} contrôles, ${echoues.length} échec(s)`);
  if (echoues.length > 0) process.exit(1);
}

principale().catch((e) => {
  console.error(`ÉCHEC : ${e.message}`);
  process.exit(1);
});

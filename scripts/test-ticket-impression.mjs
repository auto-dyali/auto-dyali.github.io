// AUTO DYALI — ticket / petite facture imprimable (logique pure).
// Exécution : node --test scripts/test-ticket-impression.mjs

import test from "node:test";
import assert from "node:assert/strict";
import {
  construireTicketHtml,
  echapperTicket,
  montantMad,
} from "../src/lib/ticket-impression.ts";

const etab = {
  nom: "AUTO DYALI CASABLANCA",
  adresse: "12 rue des Garages",
  ville: "Casablanca",
  telephone: "0522123456",
  email: "contact@auto-dyali.ma",
};

const ticket = {
  reference: "VNT-2026-000123",
  date: "10/12/2026 14:32",
  statut: "paid",
  client: "Karim Benali",
  vehicule: "12345-A-6 — Dacia Logan",
  lignes: [
    { libelle: "Vidange 5W30", quantite: 1, prixUnitaire: 350 },
    { libelle: "Filtre <huile> & air", quantite: 2, prixUnitaire: 80 },
  ],
  brutHt: 510,
  remise: 10,
  baseHtNette: 500,
  tvaParTaux: [{ taux: 20, montant: 100 }],
  totalTtc: 600,
  reglements: [{ mode: "Espèces", montant: 700 }],
  monnaie: 100,
  reste: 0,
};

test("montant MAD à deux décimales", () => {
  const normaliser = (v) => v.replace(/[\u00a0\u202f]/g, " ");
  assert.equal(normaliser(montantMad(1234.5)), "1 234,50 MAD");
  assert.equal(montantMad(0), "0,00 MAD");
  assert.equal(montantMad(Number.NaN), "0,00 MAD");
});

test("échappement HTML des libellés et identités", () => {
  assert.equal(echapperTicket(`<script>"x"&'y'`), "&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;");
});

test("le ticket contient l'en-tête établissement et les coordonnées", () => {
  const html = construireTicketHtml(ticket, etab, { autoPrint: false });
  assert.match(html, /AUTO DYALI CASABLANCA/);
  assert.match(html, /12 rue des Garages, Casablanca/);
  assert.match(html, /Tél : 0522123456/);
  assert.match(html, /contact@auto-dyali\.ma/);
});

test("le ticket contient toutes les lignes et les totaux exacts", () => {
  const html = construireTicketHtml(ticket, etab, { autoPrint: false });
  assert.match(html, /VNT-2026-000123/);
  assert.match(html, /Karim Benali/);
  assert.match(html, /Dacia Logan/);
  assert.match(html, /Vidange 5W30/);
  assert.match(html, /350,00 MAD/);
  assert.match(html, /Sous-total HT/);
  assert.match(html, /Remise/);
  assert.match(html, /- 10,00 MAD/);
  assert.match(html, /TVA 20%/);
  assert.match(html, /TOTAL TTC/);
  assert.match(html, /600,00 MAD/);
  assert.match(html, /Monnaie rendue/);
  assert.match(html, /100,00 MAD/);
});

test("les libellés sont échappés dans le document imprimé", () => {
  const html = construireTicketHtml(ticket, etab, { autoPrint: false });
  assert.match(html, /Filtre &lt;huile&gt; &amp; air/);
  assert.doesNotMatch(html, /Filtre <huile>/);
});

test("client absent = Comptoir", () => {
  const html = construireTicketHtml({ ...ticket, client: null }, null, { autoPrint: false });
  assert.match(html, /Client : Comptoir/);
  assert.match(html, /AUTO DYALI/);
});

test("statut non payé : mention à régler et reste affiché", () => {
  const html = construireTicketHtml(
    { ...ticket, statut: "partial", reste: 150, monnaie: 0 },
    etab,
    { autoPrint: false },
  );
  assert.match(html, /TICKET — À RÉGLER/);
  assert.match(html, /Reste à payer/);
  assert.match(html, /150,00 MAD/);
  assert.doesNotMatch(html, /Monnaie rendue/);
});

test("statut payé : mention ticket de vente, sans reste", () => {
  const html = construireTicketHtml(ticket, etab, { autoPrint: false });
  assert.match(html, /TICKET DE VENTE/);
  assert.doesNotMatch(html, /Reste à payer/);
});

test("script d'impression automatique seulement si demandé", () => {
  const avec = construireTicketHtml(ticket, etab);
  const sans = construireTicketHtml(ticket, etab, { autoPrint: false });
  assert.match(avec, /window\.print\(\)/);
  assert.doesNotMatch(sans, /window\.print\(\)/);
});

test("format d'impression thermique 80 mm déclaré", () => {
  const html = construireTicketHtml(ticket, etab, { autoPrint: false });
  assert.match(html, /@page \{ size: 80mm auto/);
  assert.match(html, /width: 80mm/);
});

// AUTO DYALI — Tests unitaires de la logique d'attention WhatsApp (pure).
// Exécution : node --experimental-strip-types --test scripts/test-whatsapp-attention.mjs
// Couvre : comptage des éléments nécessitant une attention (indicateur discret
// de l'icône WhatsApp globale), règles explicites (canaux, statuts, lecture).

import {
  compterAttentesWhatsApp,
  ATTENTE_VIDE,
  LIBELLE_STATUT_MESSAGE_WHATSAPP,
} from "../src/lib/whatsapp-attention.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu « ${b} », obtenu « ${a} »`); }
function vrai(c, msg) { if (!c) throw new Error(msg); }

console.log("ÉTATS VIDES / DÉGRADÉS");
test("null/undefined → aucune attente (jamais d'erreur bloquante)", () => {
  const r1 = compterAttentesWhatsApp(null, null);
  egal(r1.total, 0, "total"); egal(r1.aEnvoyer, 0, "aEnvoyer"); egal(r1.echecs, 0, "echecs"); egal(r1.nonLues, 0, "nonLues");
  const r2 = compterAttentesWhatsApp([], []);
  egal(r2.total, 0, "tableaux vides");
  egal(ATTENTE_VIDE.total, 0, "ATTENTE_VIDE");
});

console.log("MESSAGES DE CHÈQUES (cheque_messages)");
test("a_envoyer et echec comptent, « envoye » JAMAIS", () => {
  const r = compterAttentesWhatsApp(
    [
      { channel: "whatsapp", status: "a_envoyer" },
      { channel: "whatsapp", status: "a_envoyer" },
      { channel: "whatsapp", status: "echec" },
      { channel: "whatsapp", status: "envoye" },
      { channel: "whatsapp", status: "envoye" },
      { channel: "whatsapp", status: "envoye" },
    ],
    [],
  );
  egal(r.aEnvoyer, 2, "en file");
  egal(r.echecs, 1, "échecs");
  egal(r.total, 3, "total — 'envoye' ne doit jamais compter");
});
test("channel absent → considéré whatsapp (rétrocompatibilité)", () => {
  const r = compterAttentesWhatsApp([{ status: "a_envoyer" }], []);
  egal(r.aEnvoyer, 1, "channel absent = whatsapp");
});
test("autres canaux (sms) exclus", () => {
  const r = compterAttentesWhatsApp(
    [
      { channel: "sms", status: "a_envoyer" },
      { channel: "sms", status: "echec" },
    ],
    [],
  );
  egal(r.total, 0, "sms n'est pas WhatsApp");
});

console.log("NOTIFICATIONS CLIENTS (client_notifications)");
test("seules les whatsapp NON lues comptent", () => {
  const r = compterAttentesWhatsApp([], [
    { channel: "whatsapp", is_read: false },
    { channel: "whatsapp", is_read: false },
    { channel: "whatsapp", is_read: true },
    { channel: "inapp", is_read: false },
    { channel: "email", is_read: false },
  ]);
  egal(r.nonLues, 2, "2 non lues whatsapp");
  egal(r.total, 2, "total");
});
test("is_read null/undefined ≠ lu (prudence : compte comme non lu ? NON — strict false)", () => {
  // Règle explicite : is_read === false uniquement. null/undefined (données
  // partielles) ne sont pas comptées pour éviter des pastilles fantômes.
  const r = compterAttentesWhatsApp([], [{ channel: "whatsapp", is_read: null }]);
  egal(r.nonLues, 0, "is_read null non compté");
});

console.log("COMBINAISON + LIBELLÉS HONNÊTES");
test("total = somme des trois composantes", () => {
  const r = compterAttentesWhatsApp(
    [{ channel: "whatsapp", status: "a_envoyer" }, { channel: "whatsapp", status: "echec" }],
    [{ channel: "whatsapp", is_read: false }],
  );
  egal(r.total, r.aEnvoyer + r.echecs + r.nonLues, "somme");
  egal(r.total, 3, "total combiné");
});
test("libellés de statut honnêtes (pas de « délivré »/« lu »)", () => {
  vrai(LIBELLE_STATUT_MESSAGE_WHATSAPP.a_envoyer.includes("pas encore envoyé"), "a_envoyer");
  vrai(LIBELLE_STATUT_MESSAGE_WHATSAPP.envoye.includes("accepté par le fournisseur"), "envoye");
  vrai(LIBELLE_STATUT_MESSAGE_WHATSAPP.echec.toLowerCase().includes("échec"), "echec");
  for (const s of Object.values(LIBELLE_STATUT_MESSAGE_WHATSAPP)) {
    vrai(!/délivré|lu\b/i.test(s), `libellé trompeur : ${s}`);
  }
});

console.log(`\n${ok} réussi(s), ${ko} échec(s).`);
if (ko > 0) process.exit(1);

// AUTO DYALI — Tests unitaires des modèles WhatsApp chèques (pur, sans réseau).
// Exécution : node --experimental-strip-types --test scripts/test-cheque-whatsapp-templates.mjs
// Couvre : affichage SÉCURISÉ du numéro, modèles FR/AR (tous champs exigés),
// urgence J-5/J-1/J0/retard, déduplication. Aucun envoi réel (fonctions pures).

import {
  masquerNumeroCheque,
  construireMessageRappelCheque,
  urgenceDepuisJoursRestants,
  cleDedoublonnageRappel,
} from "../supabase/functions/_shared/cheque-whatsapp-templates.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function vrai(c, msg) { if (!c) throw new Error(msg); }
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu « ${b} », obtenu « ${a} »`); }
function contient(msg, sous, msg2) { if (!msg.includes(sous)) throw new Error(`${msg2} : « ${msg} » ne contient pas « ${sous} »`); }
function neContientPas(msg, sous, msg2) { if (msg.includes(sous)) throw new Error(`${msg2} : « ${msg} » ne doit pas contenir « ${sous} »`); }

console.log("AFFICHAGE SÉCURISÉ DU NUMÉRO");
test("masque le numéro, ne révèle que les 4 derniers caractères", () => {
  const m = masquerNumeroCheque("CHQ-2026-00451");
  vrai(m.endsWith("0451"), "doit finir par 0451");
  neContientPas(m, "2026", "ne doit pas révéler l'année");
  neContientPas(m, "CHQ-2026-00451", "ne doit jamais contenir le numéro en clair");
});
test("numéro court ou vide → masquage total", () => {
  egal(masquerNumeroCheque(""), "••••", "vide");
  egal(masquerNumeroCheque("12"), "••••", "trop court");
  egal(masquerNumeroCheque("1234"), "••••", "4 caractères");
});
test("numéro à 5 caractères → masque le premier", () => {
  const m = masquerNumeroCheque("ABC12");
  vrai(m.endsWith("12") === false || m.length === 8, "format masqué");
  neContientPas(m, "ABC12", "ne doit pas révéler le numéro complet");
});

console.log("MODÈLE FRANÇAIS");
const donnees = {
  etablissement: "AUTO DYALI Agadir",
  client: "Société Atlas",
  numeroCheque: "CHQ-2026-00451",
  montant: 1250.5,
  dateDepot: "25/12/2026",
};
test("contient tous les champs exigés (établissement, client, numéro masqué, montant, date, action)", () => {
  const msg = construireMessageRappelCheque(donnees, "fr", "j_5");
  contient(msg, "AUTO DYALI Agadir", "établissement");
  contient(msg, "Société Atlas", "client");
  contient(msg, "1250.50", "montant");
  contient(msg, "25/12/2026", "date de dépôt");
  contient(msg, "••••0451", "numéro masqué");
  neContientPas(msg, "CHQ-2026-00451", "numéro en clair interdit");
  vrai(msg.length > 40, "message non trivial");
});
test("urgence retard/jour_j/j_1 produisent des libellés distincts", () => {
  const retard = construireMessageRappelCheque(donnees, "fr", "retard");
  const jj = construireMessageRappelCheque(donnees, "fr", "jour_j");
  const j1 = construireMessageRappelCheque(donnees, "fr", "j_1");
  contient(retard, "RETARD", "retard");
  contient(jj, "AUJOURD'HUI", "jour j");
  contient(j1, "DEMAIN", "j-1");
});

console.log("MODÈLE ARABE");
test("version arabe : champs exigés + numéro masqué + aucun numéro en clair", () => {
  const msg = construireMessageRappelCheque(donnees, "ar", "j_1");
  contient(msg, "AUTO DYALI Agadir", "établissement");
  contient(msg, "Société Atlas", "client");
  contient(msg, "1250.50", "montant");
  contient(msg, "25/12/2026", "date");
  contient(msg, "••••0451", "numéro masqué");
  neContientPas(msg, "CHQ-2026-00451", "numéro en clair interdit");
  // Détection d'un texte arabe (plage Unicode arabe) — garantit la langue.
  vrai(/[\u0600-\u06FF]/.test(msg), "doit contenir du texte arabe");
});
test("arabe : aucun mot français résiduel dans les actions", () => {
  for (const u of ["retard", "jour_j", "j_1", "j_5"]) {
    const msg = construireMessageRappelCheque(donnees, "ar", u);
    neContientPas(msg, "Merci", `action ${u} : français résiduel`);
    neContientPas(msg, "yourselves", `action ${u} : anglais résiduel`);
  }
});

console.log("URGENCE (logique alignée sur generate_cheque_reminders)");
test("mapping jours restants → urgence", () => {
  egal(urgenceDepuisJoursRestants(-3), "retard", "retard");
  egal(urgenceDepuisJoursRestants(0), "jour_j", "jour j");
  egal(urgenceDepuisJoursRestants(1), "j_1", "j-1");
  egal(urgenceDepuisJoursRestants(5), "j_5", "j-5");
  egal(urgenceDepuisJoursRestants(3), "j_5", "j-3 → j_5 (fenêtre ≤5)");
  egal(urgenceDepuisJoursRestants(6), null, "au-delà de 5 j → pas de rappel");
  egal(urgenceDepuisJoursRestants(null), null, "échéance inconnue → pas de rappel");
});

console.log("DÉDUPLICATION");
test("clé déterministe et distincte par chèque/destinataire/urgence/jour", () => {
  const k1 = cleDedoublonnageRappel("cheque-1", "+212600000000", "j_1", "2026-12-25");
  const k2 = cleDedoublonnageRappel("cheque-1", "+212600000000", "j_1", "2026-12-25");
  const k3 = cleDedoublonnageRappel("cheque-1", "+212600000000", "j_5", "2026-12-25");
  const k4 = cleDedoublonnageRappel("cheque-2", "+212600000000", "j_1", "2026-12-25");
  egal(k1, k2, "même entrée → même clé (idempotence)");
  vrai(k1 !== k3, "urgence différente → clé différente");
  vrai(k1 !== k4, "chèque différent → clé différente");
});

console.log(`\n${ok} réussi(s), ${ko} échec(s).`);
if (ko > 0) process.exit(1);
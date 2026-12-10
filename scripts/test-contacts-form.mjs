// AUTO DYALI — formulaires clients / fournisseurs (logique pure).
// Exécution : node --test scripts/test-contacts-form.mjs

import test from "node:test";
import assert from "node:assert/strict";
import {
  decoderNotes,
  emailValide,
  encoderNotes,
  genererCodeClient,
  iceValide,
  metaClient,
  metaFournisseur,
  normaliserTelephone,
  suffixeCode,
  telephoneValide,
  validerClient,
  validerFournisseur,
} from "../src/lib/contact-form.ts";

test("téléphone : +212, 00212, 212 et espaces → format local", () => {
  assert.equal(normaliserTelephone("+212 6 12 34 56 78"), "0612345678");
  assert.equal(normaliserTelephone("00212612345678"), "0612345678");
  assert.equal(normaliserTelephone("212612345678"), "0612345678");
  assert.equal(normaliserTelephone("06.12.34.56.78"), "0612345678");
  assert.equal(normaliserTelephone("612345678"), "0612345678");
});

test("téléphone : mobiles et fixes marocains valides, le reste refusé", () => {
  assert.equal(telephoneValide("0612345678"), true);
  assert.equal(telephoneValide("0522123456"), true);
  assert.equal(telephoneValide("+212 7 00 11 22 33"), true);
  assert.equal(telephoneValide("12345"), false);
  assert.equal(telephoneValide("0212345678"), false);
  assert.equal(telephoneValide(""), false);
});

test("email et ICE", () => {
  assert.equal(emailValide("client@exemple.ma"), true);
  assert.equal(emailValide("pas-un-email"), false);
  assert.equal(iceValide("001234567890123"), true);
  assert.equal(iceValide("123"), false);
  assert.equal(iceValide("00123456789012A"), false);
});

test("code client : séquence, trous et collisions", () => {
  assert.equal(genererCodeClient([]), "CL-0001");
  assert.equal(genererCodeClient(["CL-0001", "CL-0007"]), "CL-0008");
  assert.equal(genererCodeClient(["cl-0003"]), "CL-0004");
  // Un code déjà pris ne doit jamais être proposé.
  const code = genererCodeClient(["CL-0008", "CL-0009"]);
  assert.ok(!["CL-0008", "CL-0009"].includes(code));
  assert.match(suffixeCode(), /^[A-Z0-9]{4}$/);
});

test("notes : métadonnées + texte libre, aller-retour sans perte", () => {
  const notes = encoderNotes({ type: "entreprise", ice: "001234567890123" }, "Client fidèle\nPréfère le matin");
  const decode = decoderNotes(notes);
  assert.equal(decode.meta.type, "entreprise");
  assert.equal(decode.meta.ice, "001234567890123");
  assert.equal(decode.texte, "Client fidèle\nPréfère le matin");
});

test("notes : texte simple et notes vides restent lisibles", () => {
  assert.equal(encoderNotes({}, "  "), null);
  assert.equal(encoderNotes({}, "Note libre"), "Note libre");
  const simple = decoderNotes("Note libre");
  assert.deepEqual(simple.meta, {});
  assert.equal(simple.texte, "Note libre");
  const corrompu = decoderNotes("[[AD]]{pas du json}[[/AD]]suite");
  assert.equal(corrompu.texte, "[[AD]]{pas du json}[[/AD]]suite");
});

test("client : les erreurs bloquantes sont explicites", () => {
  const base = {
    code: "CL-0001", fullName: "Youssef El Amrani", phone: "0612345678",
    email: "youssef@exemple.ma", clientType: "particulier", ice: "",
  };
  assert.deepEqual(validerClient(base), []);
  assert.equal(validerClient({ ...base, fullName: "" }).length, 1);
  assert.equal(validerClient({ ...base, phone: "123" }).length, 1);
  assert.equal(validerClient({ ...base, email: "invalide" }).length, 1);
  assert.equal(validerClient({ ...base, ice: "123" }).length, 1);
  assert.equal(validerClient({ ...base, code: "" }).length, 1);
});

test("fournisseur : raison sociale et coordonnées contrôlées", () => {
  const base = { name: "Maghreb Pièces SARL", contact: "Ali", phone: "0522123456", email: "contact@mp.ma", ice: "" };
  assert.deepEqual(validerFournisseur(base), []);
  assert.equal(validerFournisseur({ ...base, name: "" }).length, 1);
  assert.equal(validerFournisseur({ ...base, phone: "abc" }).length, 1);
  assert.equal(validerFournisseur({ ...base, email: "x" }).length, 1);
  assert.equal(validerFournisseur({ ...base, ice: "1" }).length, 1);
});

test("métadonnées client / fournisseur conservent les champs utiles", () => {
  const client = metaClient({
    code: "CL-1", fullName: "A", phone: "0612345678", email: "", clientType: "flotte",
    ice: "001234567890123", rc: "9988", address: "", city: "", notes: "",
  });
  assert.equal(client.type, "flotte");
  assert.equal(client.rc, "9988");
  const fournisseur = metaFournisseur({
    category: "Pneumatiques", ice: "", rc: "", address: "ZI", city: "Agadir",
    conditions: "30 jours", delai: "7 jours",
  });
  assert.equal(fournisseur.categorie, "Pneumatiques");
  assert.equal(fournisseur.ville, "Agadir");
  assert.equal(fournisseur.conditions, "30 jours");
});

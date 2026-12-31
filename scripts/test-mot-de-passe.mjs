/**
 * Mission formulaires (Phase 4) — Tests de la règle de mot de passe.
 *
 * Couvre :
 *   1. la règle de référence partagée (`src/lib/mot-de-passe.ts`) avec la
 *      matrice exigée par la mission (7 caractères refus, 8 sans majuscule
 *      refus, etc.) ;
 *   2. le parcours d'activation (`src/lib/activation.ts`, minimum 10 conservé) ;
 *   3. le contrat serveur partagé (`supabase/functions/_shared/contract.ts`)
 *      — la validation JavaScript ne fait pas foi ;
 *   4. les Edge Functions (structure : complexité présente, code
 *      `weak_password`, aucun mot de passe journalisé).
 *
 * Aucun réseau, aucune base, aucun compte : tests purs + structurels.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MOT_DE_PASSE_MIN,
  REGLE_MOT_DE_PASSE,
  criteresMotDePasse,
  motDePasseValide,
  premierCritereManquant,
  validerMotDePasse,
  validerPaireMotsDePasse,
} from "../src/lib/mot-de-passe.ts";
import {
  ACTIVATION_MIN_PASSWORD_LENGTH,
  validatePasswordPair,
} from "../src/lib/activation.ts";
import { validateOnboardingPayload } from "../supabase/functions/_shared/contract.ts";

const RACINE = new URL("../", import.meta.url);
const lire = (p) => readFileSync(new URL(p, RACINE), "utf8");

/* ------------------------------------------------------------------ */
/* 1. Règle de référence (mission Phase 4)                             */
/* ------------------------------------------------------------------ */

test("règle de référence : expression exacte exigée par la mission", () => {
  assert.equal(
    REGLE_MOT_DE_PASSE.source,
    "^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^A-Za-z0-9]).{8,}$",
  );
  assert.equal(MOT_DE_PASSE_MIN, 8);
});

test("matrice mission : 7 caractères → refus", () => {
  // "Abord1!" = 7 caractères, complexité complète : la longueur prime.
  assert.ok(validerMotDePasse("Abord1!"));
  assert.match(validerMotDePasse("Abord1!") ?? "", /caractères/);
  assert.equal(motDePasseValide("Abord1!"), false);
});

test("matrice mission : 8 caractères sans majuscule → refus", () => {
  const erreur = premierCritereManquant("abcd123!");
  assert.ok(erreur);
  assert.match(erreur, /majuscule/i);
  assert.equal(REGLE_MOT_DE_PASSE.test("abcd123!"), false);
});

test("matrice mission : 8 caractères sans minuscule → refus", () => {
  const erreur = premierCritereManquant("ABCD123!");
  assert.ok(erreur);
  assert.match(erreur, /minuscule/i);
  assert.equal(REGLE_MOT_DE_PASSE.test("ABCD123!"), false);
});

test("matrice mission : 8 caractères sans chiffre → refus", () => {
  const erreur = premierCritereManquant("Abcdefg!");
  assert.ok(erreur);
  assert.match(erreur, /chiffre/i);
  assert.equal(REGLE_MOT_DE_PASSE.test("Abcdefg!"), false);
});

test("matrice mission : 8 caractères sans caractère spécial → refus", () => {
  const erreur = premierCritereManquant("Abcdefg1");
  assert.ok(erreur);
  assert.match(erreur, /spécial/i);
  assert.equal(REGLE_MOT_DE_PASSE.test("Abcdefg1"), false);
});

test("matrice mission : mot de passe conforme (8 caractères) → accepté", () => {
  // "Azerty1!" = 8 caractères : majuscule + minuscules + chiffre + spécial.
  assert.equal(premierCritereManquant("Azerty1!"), null);
  assert.equal(validerMotDePasse("Azerty1!"), null);
  assert.equal(motDePasseValide("Azerty1!"), true);
  assert.equal(REGLE_MOT_DE_PASSE.test("Azerty1!"), true);
  // Et un mot de passe long conforme reste accepté.
  assert.equal(validerMotDePasse("AutoDyali2026!Pro"), null);
});

test("matrice mission : confirmation différente → refus", () => {
  const erreur = validerPaireMotsDePasse("Azerty1!", "Azerty2!");
  assert.ok(erreur);
  assert.match(erreur, /correspondent/);
  assert.equal(validerPaireMotsDePasse("Azerty1!", "Azerty1!"), null);
});

test("critères : liste complète avec état par critère", () => {
  // "Azerty" = 6 caractères : longueur insuffisante, pas de chiffre, pas de spécial.
  const criteres = criteresMotDePasse("Azerty", 8);
  assert.equal(criteres.length, 5);
  const parCle = Object.fromEntries(criteres.map((c) => [c.cle, c.valide]));
  assert.deepEqual(parCle, {
    longueur: false,
    majuscule: true,
    minuscule: true,
    chiffre: false,
    special: false,
  });
  // Un mot de passe conforme satisfait les cinq critères.
  const conformes = Object.fromEntries(
    criteresMotDePasse("Azerty1!", 8).map((c) => [c.cle, c.valide]),
  );
  assert.ok(Object.values(conformes).every(Boolean));
});

test("les caractères accentués comptent comme caractères spéciaux", () => {
  // "Azerty12" (8 caractères) : aucun caractère spécial → refus.
  assert.ok(validerMotDePasse("Azerty12"));
  // "Azertyé1!" : é et ! sont des caractères spéciaux au sens de la règle.
  assert.equal(validerMotDePasse("Azertyé1!"), null);
});

/* ------------------------------------------------------------------ */
/* 2. Parcours d'activation (minimum 10 conservé + complexité)         */
/* ------------------------------------------------------------------ */

test("activation : minimum 10 caractères conservé (plus strict que 8)", () => {
  assert.equal(ACTIVATION_MIN_PASSWORD_LENGTH, 10);
  // Conforme à la règle de référence (8) mais trop court pour l'activation :
  assert.ok(validatePasswordPair("Azerty1!", "Azerty1!"));
  assert.match(validatePasswordPair("Azerty1!", "Azerty1!") ?? "", /10 caractères/);
  // 10 caractères conformes : accepté.
  assert.equal(validatePasswordPair("Azertyui1!", "Azertyui1!"), null);
});

test("activation : complexité exigée (pas de lettre+chiffre simple)", () => {
  assert.ok(validatePasswordPair("Password123", "Password123")); // sans spécial
  assert.match(validatePasswordPair("Password123", "Password123") ?? "", /spécial/);
  assert.ok(validatePasswordPair("password123!", "password123!")); // sans majuscule
  assert.match(validatePasswordPair("password123!", "password123!") ?? "", /majuscule/);
  assert.ok(validatePasswordPair("PASSWORD123!", "PASSWORD123!")); // sans minuscule
  assert.ok(validatePasswordPair("PasswordAB!", "PasswordAB!")); // sans chiffre
  assert.ok(validatePasswordPair("Abcdefghij1", "Abcdefghij1")); // sans spécial
});

test("activation : confirmation différente → refus même si le mot de passe est conforme", () => {
  assert.match(
    validatePasswordPair("Azertyui1!", "Azertyui2!") ?? "",
    /correspondent/,
  );
});

/* ------------------------------------------------------------------ */
/* 3. Contrat serveur partagé (onboarding Garage/Entreprise)           */
/* ------------------------------------------------------------------ */

const REQUEST_ID = "3f1c8d2a-9b4e-4c7a-8f2d-1a2b3c4d5e6f";

function payloadMotDePasse(temporaryPassword, temporaryPasswordConfirm) {
  return {
    contractVersion: 2,
    requestId: REQUEST_ID,
    establishment: {
      name: "Garage Test MDP",
      legalName: "Garage Test MDP SARL",
      slug: "garage-test-mdp",
      activityType: "Mécanique générale",
      professionalId: "ADY-PRO-MD9TEST",
      address: "1 Rue du Test",
      city: "Casablanca",
      region: "Casablanca-Settat",
      phone: "+212522000000",
      email: "contact@garage-test-mdp.ma",
      notes: "",
    },
    manager: {
      fullName: "Test MDP",
      email: "test.mdp@garage-test-mdp.ma",
      phone: "+212600000000",
      loginId: "test.mdp",
      temporaryPassword,
      temporaryPasswordConfirm,
    },
    subscription: {
      plan: "silver",
      paidDuration: "1an",
      paidDurationMonths: 12,
      trialDuration: "15",
      trialDurationDays: 15,
      startDate: "2026-11-17",
    },
    modules: ["clients", "dashboard"],
    permissions: [
      { module: "dashboard", canView: true, canCreate: true, canEdit: true, canDelete: false },
      { module: "clients", canView: true, canCreate: true, canEdit: true, canDelete: false },
    ],
    delivery: { email: true, whatsapp: true },
  };
}

test("contrat serveur : mot de passe temporaire complet et conforme → accepté", () => {
  const resultat = validateOnboardingPayload(payloadMotDePasse("TempPass123!", "TempPass123!"));
  assert.equal(resultat.errors["manager.temporaryPassword"], undefined);
  assert.equal(resultat.errors["manager.temporaryPasswordConfirm"], undefined);
});

test("contrat serveur : contournement client refusé — complexité revalidée côté serveur", () => {
  // Le client n'est pas la seule barrière : le contrat (bundlé dans
  // `onboard-tenant`) rejette chaque critère manquant avec un message précis.
  const sansSpecial = validateOnboardingPayload(payloadMotDePasse("TempPass123", "TempPass123"));
  assert.match(sansSpecial.errors["manager.temporaryPassword"] ?? "", /spécial/);

  const sansMajuscule = validateOnboardingPayload(payloadMotDePasse("temppass123!", "temppass123!"));
  assert.match(sansMajuscule.errors["manager.temporaryPassword"] ?? "", /majuscule/);

  const sansMinuscule = validateOnboardingPayload(payloadMotDePasse("TEMPASS123!", "TEMPASS123!"));
  assert.match(sansMinuscule.errors["manager.temporaryPassword"] ?? "", /minuscule/);

  const sansChiffre = validateOnboardingPayload(payloadMotDePasse("TempPass!xx", "TempPass!xx"));
  assert.match(sansChiffre.errors["manager.temporaryPassword"] ?? "", /chiffre/);

  const tropCourt = validateOnboardingPayload(payloadMotDePasse("Temp1!", "Temp1!"));
  assert.match(tropCourt.errors["manager.temporaryPassword"] ?? "", /10 caractères/);

  const desaccord = validateOnboardingPayload(payloadMotDePasse("TempPass123!", "TempPass123?"));
  assert.match(desaccord.errors["manager.temporaryPasswordConfirm"] ?? "", /correspondent/);
});

/* ------------------------------------------------------------------ */
/* 4. Edge Functions : structure, complexité, confidentialité          */
/* ------------------------------------------------------------------ */

const COMPLEXITE = [
  /\/\[A-Z\]\//,
  /\/\[a-z\]\//,
  /\/\\d\//,
  /\/\[\^A-Za-z0-9\]\//,
];

test("activate-manager : complexité complète + code weak_password + pas de log", () => {
  const source = lire("supabase/functions/activate-manager/index.ts");
  for (const motif of COMPLEXITE) assert.match(source, motif);
  assert.match(source, /caractère spécial/);
  assert.match(source, /weak_password/);
  // Aucun mot de passe journalisé.
  assert.doesNotMatch(source, /console\.(log|info|debug)\([^)]*password/i);
});

test("create-member-account : complexité complète + code weak_password + pas de log", () => {
  const source = lire("supabase/functions/create-member-account/index.ts");
  for (const motif of COMPLEXITE) assert.match(source, motif);
  assert.match(source, /caractère spécial/);
  assert.match(source, /weak_password/);
  assert.doesNotMatch(source, /console\.(log|info|debug)\([^)]*password/i);
});

test("secure-update-password : EF préparée (parcours changement/récupération)", () => {
  const source = lire("supabase/functions/secure-update-password/index.ts");
  for (const motif of COMPLEXITE) assert.match(source, motif);
  assert.match(source, /caractère spécial/);
  // L'identité de l'appelant vient de SON JWT : il ne change que son propre mot de passe.
  assert.match(source, /auth\.getUser\(\)/);
  assert.match(source, /updateUserById/);
  // Aucun mot de passe journalisé ni renvoyé.
  assert.doesNotMatch(source, /console\.(log|info|debug)\([^)]*password/i);
});

test("contrat partagé : complexité présente dans contract.ts (source autonome Deno)", () => {
  const source = lire("supabase/functions/_shared/contract.ts");
  for (const motif of COMPLEXITE) assert.match(source, motif);
  assert.match(source, /caractère spécial/);
});

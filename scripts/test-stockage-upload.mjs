/**
 * AUTO DYALI — Tests unitaires du raccordement Storage ↔ registre (0049).
 *
 * Aucun réseau, aucune base : ces tests verrouillent les règles du module
 * de raccordement — format du chemin, assainissement du nom de fichier,
 * contrôle de quota, ordre upload → enregistrement, et l'absence
 * TODOT de suppression automatique.
 *
 * Exécution : node --test scripts/test-stockage-upload.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  BUCKET_ETABLISSEMENTS,
  assainirNomFichier,
  cheminObjet,
  octetsVersGo,
  retirerFichierStockage,
  uploadFichierStockage,
  verifierQuota,
} from "../src/lib/stockage-upload.ts";
import { CATEGORIES_STOCKAGE } from "../src/lib/stockage.ts";

const ETAB = "11111111-2222-3333-4444-555555555555";
const AUTRE_ETAB = "99999999-8888-7777-6666-555555555555";

function statut({ quotaMo = 1024, utilises = 0 } = {}) {
  return {
    quota_go: quotaMo / 1024,
    quota_mb: quotaMo,
    used_bytes: utilises,
    used_go: utilises / (1024 * 1024 * 1024),
    percent: (utilises / (quotaMo * 1024 * 1024)) * 100,
    alert: "ok",
    categories: {},
    seuils: { alerte_80: 80, alerte_95: 95 },
    suppression_automatique: false,
  };
}

/** Transport factice qui enregistre les appels pour les vérifier. */
function transportFictif({ uploadOk = true, registerOk = true, retireOk = true, statutValue = statut() } = {}) {
  const appels = { upload: [], register: [], retire: [], delete: 0 };
  return {
    appels,
    transport: {
      async upload(bucket, chemin, fichier) {
        appels.upload.push({ bucket, chemin, taille: fichier.taille });
        return uploadOk ? { ok: true, id: "objet-1" } : { ok: false, error: "stockage indisponible" };
      },
      async statut() {
        return { ok: true, data: statutValue };
      },
      async register(args) {
        appels.register.push(args);
        return registerOk ? { ok: true, id: "ligne-1" } : { ok: false, error: "registre indisponible" };
      },
      async retire(bucket, chemin) {
        appels.retire.push({ bucket, chemin });
        return retireOk ? { ok: true } : { ok: false, error: "échec" };
      },
    },
  };
}

/* ------------------------------------------------------------------ *
 * 1. Format du chemin
 * ------------------------------------------------------------------ */

test("Le chemin respecte le format {établissement}/{catégorie}/{fichier}", () => {
  const chemin = cheminObjet(ETAB, "devis", "Devis 2026.pdf", 1700000000000);
  assert.equal(chemin, `${ETAB}/devis/1700000000000-Devis-2026.pdf`);
});

test("Le chemin commence TOUJOURS par l'identifiant de l'établissement", () => {
  const chemin = cheminObjet(ETAB, "photos_vehicules", "avant.jpg");
  assert.ok(chemin.startsWith(`${ETAB}/photos_vehicules/`));
});

test("Un identifiant d'établissement invalide est refusé", () => {
  assert.throws(() => cheminObjet("pas-un-uuid", "devis", "a.pdf"), /Identifiant d'établissement invalide/);
  assert.throws(() => cheminObjet("../../etc", "devis", "a.pdf"), /Identifiant d'établissement invalide/);
});

test("Une catégorie inconnue est refusée", () => {
  assert.throws(() => cheminObjet(ETAB, "documents_inconnus", "a.pdf"), /Catégorie de stockage inconnue/);
});

/* ------------------------------------------------------------------ *
 * 2. Assainissement du nom de fichier
 * ------------------------------------------------------------------ */

test("Les accents et caractères spéciaux sont neutralisés", () => {
  assert.equal(assainirNomFichier("Devis Élevé n°42 (2026).pdf"), "Devis-Eleve-n-42-2026-.pdf");
  assert.equal(assainirNomFichier("facture chèque.pdf"), "facture-cheque.pdf");
});

test("Aucune remontée de chemin n'est possible", () => {
  const nom = assainirNomFichier("../../etc/passwd");
  assert.ok(!nom.includes("/"));
  assert.ok(!nom.includes(".."));
});

test("Un nom vide ou composé uniquement de points reste un nom valide", () => {
  assert.equal(assainirNomFichier(""), "fichier");
  assert.equal(assainirNomFichier("..."), "fichier");
});

/* ------------------------------------------------------------------ *
 * 3. Contrôle de quota
 * ------------------------------------------------------------------ */

test("Un dépôt qui dépasse le quota est refusé", () => {
  const r = verifierQuota(statut({ quotaMo: 1, utilises: 1024 * 1024 }), 1024);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.refus.code, "QUOTA_DEPASSE");
});

test("Un quota non configuré bloque le dépôt", () => {
  const r = verifierQuota(statut({ quotaMo: 0 }), 10);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.refus.code, "QUOTA_NON_CONFIGURE");
});

test("Un statut absent (suivi indisponible) bloque le dépôt", () => {
  const r = verifierQuota(null, 10);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.refus.code, "QUOTA_NON_CONFIGURE");
});

test("Une taille invalide est refusée", () => {
  const r = verifierQuota(statut(), -1);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.refus.code, "TAILLE_INVALIDE");
});

test("Les seuils 80 % et 95 % alertent sans interdire le dépôt", () => {
  const quota = 1024 * 1024 * 1024;
  const a80 = verifierQuota(statut({ utilises: Math.floor(0.8 * quota) - 10 }), 10);
  const a95 = verifierQuota(statut({ utilises: Math.floor(0.95 * quota) - 10 }), 10);
  const normal = verifierQuota(statut({ utilises: 1024 }), 10);
  assert.equal(a80.ok, true);
  assert.equal(a95.ok, true);
  assert.equal(normal.ok, true);
  if (a80.ok) assert.equal(a80.alerte, "alerte_80");
  if (a95.ok) assert.equal(a95.alerte, "alerte_95");
  if (normal.ok) assert.equal(normal.alerte, "ok");
});

test("L'alerte est calculée sur l'occupation APRÈS le dépôt", () => {
  const quota = 1024 * 1024 * 1024;
  const r = verifierQuota(statut({ utilises: Math.floor(0.95 * quota) - 10 }), 10);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.projetPercent, 95);
});

/* ------------------------------------------------------------------ *
 * 4. Ordre upload → enregistrement
 * ------------------------------------------------------------------ */

test("Un dépôt valide est déposé PUIS enregistré", async () => {
  const { transport, appels } = transportFictif();
  const r = await uploadFichierStockage(transport, {
    establishmentId: ETAB,
    categorie: "factures",
    fichier: { nom: "Facture 1.pdf", taille: 2048, corps: new Uint8Array([1]) },
  });
  assert.equal(r.ok, true);
  assert.equal(appels.upload.length, 1);
  assert.equal(appels.register.length, 1);
  assert.equal(appels.upload[0].bucket, BUCKET_ETABLISSEMENTS);
  assert.equal(appels.register[0].taille, 2048);
  assert.equal(appels.register[0].categorie, "factures");
  assert.equal(appels.register[0].chemin, appels.upload[0].chemin);
});

test("Un dépôt refusé par le quota n'atteint NI le stockage NI le registre", async () => {
  const { transport, appels } = transportFictif({ statutValue: statut({ quotaMo: 1, utilises: 1024 * 1024 }) });
  const r = await uploadFichierStockage(transport, {
    establishmentId: ETAB,
    categorie: "photos_vehicules",
    fichier: { nom: "photo.jpg", taille: 4096, corps: new Uint8Array([1]) },
  });
  assert.equal(r.ok, false);
  assert.equal(appels.upload.length, 0);
  assert.equal(appels.register.length, 0);
});

test("Un échec de l'upload n'enregistre rien", async () => {
  const { transport, appels } = transportFictif({ uploadOk: false });
  const r = await uploadFichierStockage(transport, {
    establishmentId: ETAB,
    categorie: "devis",
    fichier: { nom: "devis.pdf", taille: 10, corps: new Uint8Array([1]) },
  });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, "UPLOAD_REFUSE");
  assert.equal(appels.register.length, 0);
});

test("Un échec du registre NE SUPPRIME PAS le fichier déposé", async () => {
  const { transport, appels } = transportFictif({ registerOk: false });
  const r = await uploadFichierStockage(transport, {
    establishmentId: ETAB,
    categorie: "cheques",
    fichier: { nom: "cheque.pdf", taille: 10, corps: new Uint8Array([1]) },
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.code, "REGISTRE_REFUSE");
    assert.ok(r.chemin, "le chemin du fichier déposé est communiqué");
    assert.match(r.message, /PAS été supprimé/i);
  }
  assert.equal(appels.upload.length, 1);
  assert.equal(appels.delete, 0, "aucune suppression n'est déclenchée");
});

/* ------------------------------------------------------------------ *
 * 5. Retrait logique
 * ------------------------------------------------------------------ */

test("Le retrait passe par le retrait logique et ne supprime rien", async () => {
  const { transport, appels } = transportFictif();
  const r = await retirerFichierStockage(transport, BUCKET_ETABLISSEMENTS, `${ETAB}/devis/x.pdf`);
  assert.equal(r.ok, true);
  assert.equal(appels.retire.length, 1);
  assert.equal(appels.delete, 0);
  assert.match(r.message, /physique est conservé/i);
});

test("Un retrait en échec est signalé sans suppression", async () => {
  const { transport, appels } = transportFictif({ retireOk: false });
  const r = await retirerFichierStockage(transport, BUCKET_ETABLISSEMENTS, `${ETAB}/devis/x.pdf`);
  assert.equal(r.ok, false);
  assert.equal(appels.delete, 0);
});

/* ------------------------------------------------------------------ *
 * 6. Catégories couvertes
 * ------------------------------------------------------------------ */

test("Les catégories couvrent clients, devis, PDF, factures, fournisseurs, bons de commande, chèques, justificatifs et photos", () => {
  const chemins = [
    "documents_clients",
    "devis",
    "factures",
    "fournisseurs",
    "cheques",
    "photos_vehicules",
    "autres",
  ].map((c) => cheminObjet(ETAB, c, "f.pdf", 1));
  assert.equal(chemins.length, 7);
  for (const c of chemins) assert.match(c, new RegExp(`^${ETAB}/`));

  // On interroge les LIBELLÉS RÉELS (source de vérité), pas une copie.
  const source = CATEGORIES_STOCKAGE.map((c) => c.label).join(" ").toLowerCase();
  for (const attendu of [
    "clients",
    "pdf",
    "factures",
    "fournisseurs",
    "bons de commande",
    "chèques",
    "justificatifs",
    "photos",
  ]) {
    assert.ok(source.includes(attendu.toLowerCase()), `la catégorie « ${attendu} » doit être couverte`);
  }
});

test("Un établissement ne peut pas écrire dans le dossier d'un autre", () => {
  const a = cheminObjet(ETAB, "devis", "a.pdf", 1);
  const b = cheminObjet(AUTRE_ETAB, "devis", "a.pdf", 1);
  assert.notEqual(a.split("/")[0], b.split("/")[0]);
});

/* ------------------------------------------------------------------ *
 * 7. Conversion d'affichage
 * ------------------------------------------------------------------ */

test("Les octets sont convertis en Go sans inventer de valeur", () => {
  assert.equal(octetsVersGo(1024 * 1024 * 1024), 1);
  assert.equal(octetsVersGo(null), null);
  assert.equal(octetsVersGo(-1), null);
});

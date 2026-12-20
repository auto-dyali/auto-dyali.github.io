import { test, expect, type Page } from '@playwright/test';

/**
 * Chantier 2 (complément) — Fiche intervention Employé simplifiée + catalogue
 * automobile international (Staging, données de test uniquement).
 *
 * Couvre :
 *  • création rapide : les 5 champs descriptifs supprimés ne sont plus affichés
 *    ni requis (Motif de visite, type, kilométrage suffisent) ;
 *  • parcours dépendant Type → Marque → Modèle → Génération → Année →
 *    Motorisation, avec détails techniques remplis depuis le catalogue ;
 *  • thermique (Renault Captur essence), électrique chinois (BYD Atto 3),
 *    hybride (Toyota Corolla), plusieurs générations/années/motorisations ;
 *  • année incohérente avec la génération refusée (saisie contrôlée) ;
 *  • saisie manuelle contrôlée d'un véhicule absent (Autre marque / Autre
 *    modèle / génération et motorisation libres, énergie/boîte/transmission) ;
 *  • recherche rapide catalogue (BYD) et recherche rapide des véhicules du
 *    client (plaque/marque/modèle), réutilisation d'un véhicule enregistré
 *    après rechargement complet de la page ;
 *  • enregistrement de l'intervention avec véhicule sélectionné, rechargement
 *    de la fiche détail, conservation du lien véhicule.
 *
 * Prérequis Staging : E2E_TEST_EMAIL / E2E_TEST_PASSWORD
 * (`.env.playwright.local`, projet yocufscgninxiihwiepa ; jamais la Production).
 * Preuves : tests/e2e/evidence/employe-catalogue-vehicule/.
 */

const EMP_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
const EMP_PASS = process.env.E2E_TEST_PASSWORD ?? '';
const EVIDENCE = 'tests/e2e/evidence/employe-catalogue-vehicule';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

async function ouvrirNouveauVehicule(page: Page) {
  const bouton = page.getByRole('button', { name: /\+ Nouveau véhicule/i });
  await bouton.click();
  await expect(page.getByLabel('Type de véhicule')).toBeVisible({ timeout: 15_000 });
}

async function creerVehicule(page: Page, plaque: string) {
  await page.getByLabel('Immatriculation / matricule *').fill(plaque);
  await page.getByRole('button', { name: 'Créer le véhicule', exact: true }).click();
  await expect(async () => {
    const info = await page.locator('.iv-alert-info').first().innerText().catch(() => '');
    const erreurs = (await page.locator('.iv-alert-error').allInnerTexts()).join(' | ');
    expect(`${info} ${erreurs}`.includes(plaque) && !erreurs, `véhicule ${plaque} non créé — info="${info}" erreur="${erreurs}"`).toBe(true);
  }).toPass({ timeout: 20_000 });
  const selectVehicule = page.getByRole('combobox', { name: 'Véhicule du client', exact: true });
  await expect(selectVehicule).not.toHaveValue('');
}

test.describe('Employé — fiche simplifiée + catalogue véhicule international (Staging)', () => {
  test.skip(!EMP_EMAIL || !EMP_PASS, 'Compte E2E requis : E2E_TEST_EMAIL/PASSWORD (.env.playwright.local)');

  test('saisie rapide, catalogue dépendant, recherche rapide, saisie manuelle, réutilisation et rechargement', async ({ page }) => {
    test.setTimeout(420_000);
    page.on('dialog', (d) => { void d.accept(); });
    page.setDefaultTimeout(20_000);

    const RUN = Date.now().toString().slice(-6);
    const CLIENT_NOM = `E2E Catalogue ${RUN}`;
    const TEL = `06${Date.now().toString().slice(-8)}`;
    const PLAQUE_A = `E2E${RUN}A`;
    const PLAQUE_B = `E2E${RUN}B`;
    const PLAQUE_C = `E2E${RUN}C`;
    const PLAQUE_D = `E2E${RUN}D`;
    const MOTIF = `Motif Catalogue Vehicule ${RUN}`;

    await login(page, EMP_EMAIL, EMP_PASS);
    await page.goto('/employe/interventions/nouvelle/');
    await expect(page.getByRole('heading', { name: /nouvelle intervention/i })).toBeVisible({ timeout: 30_000 });

    // ---------- 0. Simplification : les 5 champs descriptifs ont disparu ----------
    for (const label of [
      /Problème signalé par le client/i,
      /Symptômes \/ constat employé/i,
      /Diagnostic \(mécanicien\)/i,
      /Travaux demandés \/ à effectuer/i,
      /Observations réception \/ état véhicule/i,
    ]) {
      await expect(page.getByLabel(label)).toHaveCount(0);
    }
    await expect(page.getByLabel(/Motif de visite/i)).toBeVisible();

    // ---------- 1. Client de test isolé ----------
    await page.getByRole('button', { name: /\+ Nouveau client/i }).click();
    await page.getByLabel('Prénom', { exact: true }).fill('Test');
    await page.getByLabel('Nom *', { exact: true }).fill(CLIENT_NOM);
    await page.getByLabel('Téléphone principal *', { exact: true }).fill(TEL);
    await page.getByRole('button', { name: 'Créer le client', exact: true }).click();
    const clientSelect = page.getByRole('combobox', { name: 'Client', exact: true });
    await expect(clientSelect).not.toHaveValue('', { timeout: 20_000 });

    // ---------- 2. Véhicule thermique : Renault Captur (SUV, génération, année, motorisation) ----------
    await ouvrirNouveauVehicule(page);
    await page.getByLabel('Type de véhicule').selectOption('suv');
    await page.getByLabel('Marque du véhicule').selectOption('Renault');
    // Type → Marque → Modèle : seuls les modèles SUV de Renault sont proposés.
    const modeleSelect = page.getByLabel('Modèle du véhicule');
    await expect(modeleSelect.locator('option')).toContainText(['Captur']);
    await expect(modeleSelect.locator('option')).not.toContainText(['Clio']);
    await modeleSelect.selectOption('Captur');
    await page.getByLabel('Génération du véhicule').selectOption('Captur (2019)');
    await page.getByLabel('Année du véhicule').fill('2020');
    await page.getByLabel('Motorisation du véhicule').selectOption('1.3 TCe 130');

    // Détails techniques déduits de la motorisation catalogue.
    await expect(page.getByLabel('Carburant ou énergie du véhicule')).toHaveValue('essence');
    await expect(page.getByLabel('Cylindrée du véhicule')).toHaveValue('1332');
    await expect(page.getByLabel('Puissance du véhicule')).toHaveValue('130');
    await expect(page.getByLabel('Boîte de vitesses du véhicule')).toHaveValue(/automatique 7/i);

    // Saisie contrôlée : année incohérente avec la génération choisie → refus.
    await page.getByLabel('Immatriculation / matricule *').fill(PLAQUE_A);
    await page.getByLabel('Année du véhicule').fill('2010');
    await page.getByRole('button', { name: 'Créer le véhicule', exact: true }).click();
    await expect(page.locator('.iv-alert-error')).toContainText(/incohérente avec la génération/i);

    await page.getByLabel('Année du véhicule').fill('2020');
    await page.getByLabel('Kilométrage', { exact: true }).fill('54000');
    await page.getByLabel('Couleur').fill('Bleu');
    await page.getByLabel('Version ou finition du véhicule').fill('Intens');
    await page.getByRole('button', { name: 'Créer le véhicule', exact: true }).click();
    const infoVehicule = page.locator('.iv-alert-info').first();
    await expect(infoVehicule).toContainText(PLAQUE_A, { timeout: 15_000 });
    await expect(infoVehicule).toContainText('Renault Captur');
    await expect(infoVehicule).toContainText('2020');
    await expect(infoVehicule).toContainText('Captur (2019)');
    await expect(infoVehicule).toContainText('1.3 TCe 130');
    await expect(infoVehicule).toContainText('essence');
    await expect(infoVehicule).toContainText('voiture');

    // ---------- 3. Électrique chinois + recherche rapide catalogue : BYD Atto 3 ----------
    await ouvrirNouveauVehicule(page);
    await page.getByLabel('Type de véhicule').selectOption('suv');
    await page.getByLabel('Recherche rapide catalogue').fill('atto');
    const resultats = page.getByRole('listbox', { name: 'Résultats catalogue' });
    await expect(resultats).toBeVisible({ timeout: 10_000 });
    await resultats.getByRole('button', { name: /BYD.*Atto 3/i }).first().click();
    await expect(page.getByLabel('Marque du véhicule')).toHaveValue('BYD');
    await expect(page.getByLabel('Modèle du véhicule')).toHaveValue('Atto 3');
    const motorisationSelect = page.getByLabel('Motorisation du véhicule');
    // Dépendance génération → motorisation : chaque génération n'expose que ses moteurs.
    await page.getByLabel('Génération du véhicule').selectOption('ATTO 3 (2022)');
    await expect(motorisationSelect.locator('option')).toContainText(['Extended Range 60.48 kWh FWD']);
    await expect(motorisationSelect.locator('option')).not.toContainText(['74.8 KWh AWD']);
    await page.getByLabel('Génération du véhicule').selectOption('ATTO 3 (2025)');
    await page.getByLabel('Année du véhicule').fill('2025');
    await motorisationSelect.selectOption('74.8 KWh AWD');
    await expect(page.getByLabel('Carburant ou énergie du véhicule')).toHaveValue('electrique');
    await expect(page.getByLabel('Cylindrée du véhicule')).toHaveValue('');
    await expect(page.getByLabel('Puissance du véhicule')).toHaveValue('449');
    await expect(page.getByLabel('Boîte de vitesses du véhicule')).toHaveValue('Automatique 1');
    await expect(page.getByLabel('Transmission du véhicule')).toHaveValue('4x4');
    await creerVehicule(page, PLAQUE_B);
    await expect(page.locator('.iv-alert-info').first()).toContainText('BYD Atto 3');
    await expect(page.locator('.iv-alert-info').first()).toContainText('electrique');
    await expect(page.locator('.iv-alert-info').first()).toContainText('4x4');

    // ---------- 4. Hybride : Toyota Corolla ----------
    await ouvrirNouveauVehicule(page);
    await page.getByLabel('Type de véhicule').selectOption('tourisme');
    await page.getByLabel('Marque du véhicule').selectOption('Toyota');
    await page.getByLabel('Modèle du véhicule').selectOption('Corolla');
    await page.getByLabel('Génération du véhicule').selectOption('Corolla XII');
    await page.getByLabel('Année du véhicule').fill('2021');
    await page.getByLabel('Motorisation du véhicule').selectOption('1.8 hybride 140');
    await expect(page.getByLabel('Carburant ou énergie du véhicule')).toHaveValue('hybride');
    await expect(page.getByLabel('Cylindrée du véhicule')).toHaveValue('1798');
    await expect(page.getByLabel('Puissance du véhicule')).toHaveValue('140');
    await creerVehicule(page, PLAQUE_C);
    await expect(page.locator('.iv-alert-info').first()).toContainText('Toyota Corolla');
    await expect(page.locator('.iv-alert-info').first()).toContainText('hybride');

    // ---------- 5. Saisie manuelle contrôlée : véhicule absent du catalogue ----------
    await ouvrirNouveauVehicule(page);
    await page.getByLabel('Type de véhicule').selectOption('utilitaire');
    // Champs obligatoires contrôlés avant toute écriture.
    await page.getByRole('button', { name: 'Créer le véhicule', exact: true }).click();
    await expect(page.locator('.iv-alert-error')).toContainText(/Choisissez une marque/i);

    await page.getByLabel('Marque du véhicule').selectOption('__autre__');
    await page.getByLabel('Marque libre').fill(`Marque E2E ${RUN}`);
    await page.getByLabel('Modèle libre').fill(`Modele E2E ${RUN}`);
    await page.getByLabel('Génération du véhicule').fill('Génération 2021');
    await page.getByLabel('Année du véhicule').fill('2021');
    await page.getByLabel('Motorisation du véhicule').fill('2.0 Diesel 120');
    await page.getByLabel('Carburant ou énergie du véhicule').selectOption('diesel');
    await page.getByLabel('Cylindrée du véhicule').fill('1995');
    await page.getByLabel('Puissance du véhicule').fill('120');
    await page.getByLabel('Boîte de vitesses du véhicule').fill('Manuelle 6');
    await page.getByLabel('Transmission du véhicule').selectOption('traction');
    await page.getByLabel('Observations véhicule (facultatif)').fill(`Saisie manuelle ${RUN}`);
    await creerVehicule(page, PLAQUE_D);
    const infoManuel = page.locator('.iv-alert-info').first();
    await expect(infoManuel).toContainText(`Marque E2E ${RUN} Modele E2E ${RUN}`);
    await expect(infoManuel).toContainText('2021');
    await expect(infoManuel).toContainText('Génération 2021');
    await expect(infoManuel).toContainText('2.0 Diesel 120');
    await expect(infoManuel).toContainText('diesel');
    await expect(infoManuel).toContainText('Manuelle 6');
    await expect(infoManuel).toContainText('utilitaire');
    await page.screenshot({ path: `${EVIDENCE}/01-vehicules-crees.png`, fullPage: true });

    // ---------- 6. Rechargement complet : persistance + recherche rapide + réutilisation ----------
    await page.reload();
    await expect(page.getByRole('heading', { name: /nouvelle intervention/i })).toBeVisible({ timeout: 30_000 });
    await page.getByLabel(/Recherche client/).fill(CLIENT_NOM);
    const clientFiltre = page.getByRole('combobox', { name: 'Client', exact: true });
    await expect(clientFiltre.locator('option')).toHaveCount(2, { timeout: 20_000 });
    const clientValue = await clientFiltre.locator('option').nth(1).getAttribute('value');
    expect(clientValue).toBeTruthy();
    await clientFiltre.selectOption(clientValue!);

    const selectVehicule = page.getByRole('combobox', { name: 'Véhicule du client', exact: true });
    await expect(selectVehicule.locator('option')).toHaveCount(5, { timeout: 20_000 }); // 4 véhicules + placeholder
    await page.getByLabel('Recherche rapide véhicule').fill(PLAQUE_B);
    await expect(selectVehicule.locator('option')).toHaveCount(2);
    await selectVehicule.selectOption({ index: 1 });
    await expect(page.locator('.iv-alert-info').first()).toContainText(PLAQUE_B);
    await expect(page.locator('.iv-alert-info').first()).toContainText('BYD Atto 3');
    await page.screenshot({ path: `${EVIDENCE}/02-recherche-rapide-vehicule.png`, fullPage: true });

    // Recherche rapide par marque/modèle également.
    await page.getByLabel('Recherche rapide véhicule').fill('Corolla');
    await expect(selectVehicule.locator('option')).toHaveCount(2);
    await expect(selectVehicule.locator('option').nth(1)).toContainText(PLAQUE_C);

    // ---------- 7. Enregistrement intervention rapide (sans les 5 champs) + rechargement fiche ----------
    await page.getByLabel('Recherche rapide véhicule').fill(PLAQUE_B);
    await selectVehicule.selectOption({ index: 1 });
    await page.getByLabel(/Type d'intervention/i).selectOption('Diagnostic');
    await page.getByLabel(/Kilométrage actuel/i).fill('15000');
    await page.getByLabel(/Niveau carburant/i).selectOption('3/4');
    await page.getByLabel(/Motif de visite/i).fill(MOTIF);
    await page.getByRole('button', { name: /Créer la fiche intervention/i }).click();
    await page.waitForURL(/\/employe\/interventions\/?$/, { timeout: 60_000 });

    const card = page.locator('.iv-card', { hasText: MOTIF }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    const ref = (await card.locator('.iv-ref').innerText()).trim();
    expect(ref).toMatch(/INT-\d{8}-\d{2}/);
    await card.getByRole('link', { name: /ouvrir|reprendre|voir/i }).click();
    await page.waitForURL(/\/employe\/interventions\/detail/, { timeout: 60_000 });
    const ivId = new URL(page.url()).searchParams.get('id');
    expect(ivId, 'id intervention').toBeTruthy();

    const verifierDetail = async () => {
      await expect(page.getByRole('heading', { name: new RegExp(ref) })).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.iv-hero-fact').filter({ hasText: 'Véhicule' }).first()).toContainText(`${PLAQUE_B} — BYD Atto 3`);
      await expect(page.locator('.iv-hero-fact').filter({ hasText: 'Immatriculation' }).first()).toContainText(PLAQUE_B);
      await expect(page.getByLabel(/Type d'intervention/i)).toHaveValue('Diagnostic');
      await expect(page.getByLabel(/Motif de visite/i)).toHaveValue(MOTIF);
      // Les 5 champs descriptifs supprimés ne réapparaissent pas sur la fiche.
      await expect(page.getByText(/Informations de réception historiques/i)).toHaveCount(0);
      await expect(page.getByLabel(/Problème signalé par le client/i)).toHaveCount(0);
    };
    await verifierDetail();
    await page.screenshot({ path: `${EVIDENCE}/03-detail-intervention-vehicule.png`, fullPage: true });
    await page.reload();
    await verifierDetail();
  });
});

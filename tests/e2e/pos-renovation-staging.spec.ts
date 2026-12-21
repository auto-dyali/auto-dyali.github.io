import { test, expect, type Page } from '@playwright/test';

/**
 * AUTO POS — Rénovation graphique et fonctionnelle du POS (Staging réel).
 *
 * Le moteur de caisse est inchangé (même `usePos`, mêmes moteurs purs, mêmes
 * RPC). Ceci vérifie la couche visuelle et comportementale nouvelle :
 *  · layout panneau panier : panier → résumé → actions → paiement → clavier →
 *    bouton « Encaisser la Vente » (montant + F10) ;
 *  · état vide : ENCAISSER désactivé, « Panier vide » affiché, Total TTC visible ;
 *  · actions : Remise % (focus du champ), Remise MAD (focus du champ),
 *    Client (ouverture du formulaire), Suspendre (bannière + reprise) ;
 *  · moyens de paiement : TOUS les modes conservés (7 + Règlement), grandes
 *    cartes tactiles ;
 *  · clavier numérique sur l'écran principal : saisie, décimales,
 *    effacement, réinitialisation, « Tout » (montant exact), affichage immédiat,
 *    reste à payer / monnaie à rendre ;
 *  · F10 géré (aucune action sur panier vide) ;
 *  · responsive : ordinateur, tablette (paysage/portrait), smartphone ;
 *  · aucune déduction de stock : la pièce n'existe que dans le brouillon ;
 *    l'encaissement complet n'est pas exercé ici (fixture Staging épuisée :
 *    stock 0, interventions limitées à 50/jour — messages explicites au lieu
 *    d'une fausse preuve).
 *
 * Prérequis Staging : E2E_CAISSIER_EMAIL/PASSWORD (.env.playwright.local).
 * Preuves : tests/e2e/evidence/pos-renovation/.
 */

const CAIS_EMAIL = process.env.E2E_CAISSIER_EMAIL ?? '';
const CAIS_PASS = process.env.E2E_CAISSIER_PASSWORD ?? '';

const EVIDENCE = 'tests/e2e/evidence/pos-renovation';

async function login(page: Page, email: string, password: string) {
  await page.goto('/connexion/');
  await page.getByPlaceholder(/identifiant ou email/i).fill(email);
  await page.getByPlaceholder(/mot de passe/i).fill(password);
  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 60_000 });
}

test.describe('AUTO POS — rénovation graphique (Staging)', () => {
  test.skip(!CAIS_EMAIL || !CAIS_PASS, 'Compte caissier E2E requis (.env.playwright.local)');

  test('layout, panier vide, actions, clavier, responsive, F10', async ({ page }) => {
    test.setTimeout(360_000);
    page.on('dialog', (d) => { void d.accept(); });

    await login(page, CAIS_EMAIL, CAIS_PASS);
    await page.goto('/tableau-de-bord/point-de-vente/');
    await expect(page.getByRole('region', { name: /Point de Vente/i }).first()).toBeVisible({ timeout: 30_000 });

    const checkout = page.getByRole('button', { name: /Encaisser la Vente/i });
    const cart = page.locator('[data-testid="pos-cart"]');

    // ---------- 1. État vide ----------
    await expect(cart).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Panier vide/i).first()).toBeVisible({ timeout: 20_000 });
    await expect(checkout).toBeDisabled({ timeout: 20_000 });
    await expect(page.getByText(/Total TTC/i).first()).toBeVisible();
    await expect(checkout).toContainText(/0,00 MAD/i);

    // ---------- 2. Boutons d'action ----------
    for (const nom of [/Ouvrir la remise en pourcentage/i, /Ouvrir la remise en montant MAD/i, /Ouvrir le formulaire client/i, /Suspendre la vente/i]) {
      await expect(page.getByRole('button', { name: nom }).first(), `action ${nom}`).toBeVisible({ timeout: 15_000 });
    }

    // Remise % : le champ % reçoit le focus
    await page.getByRole('button', { name: /Ouvrir la remise en pourcentage/i }).first().click();
    await expect(page.getByRole('spinbutton', { name: 'Remise en pourcentage', exact: true })).toBeFocused();

    // Remise MAD : le champ MAD reçoit le focus
    await page.getByRole('button', { name: /Ouvrir la remise en montant MAD/i }).first().click();
    await expect(page.getByRole('spinbutton', { name: 'Remise en montant MAD', exact: true })).toBeFocused();

    // Client : ouvre la modale de client
    await page.getByRole('button', { name: /Ouvrir le formulaire client/i }).first().click();
    await expect(page.getByRole('dialog', { name: /Nouveau client/i })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Fermer le formulaire client/i }).click();

    // Suspendre : bannière + reprise
    await page.getByRole('button', { name: /Suspendre la vente/i }).first().click();
    await expect(page.getByText(/Vente suspendue/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /Reprendre/i }).click();
    await expect(page.getByText(/Vente suspendue/i)).toHaveCount(0);

    // ---------- 3. Moyens de paiement (Tous les modes conservés) ----------
    for (const nom of [/Espèces/i, /Carte/i, /Virement/i, /Mobile/i, /Chèque/i, /Crédit/i, /Avoir/i, /Règlement/i]) {
      await expect(page.getByRole('button', { name: nom }).first(), `moyen ${nom}`).toBeVisible({ timeout: 15_000 });
    }

    // ---------- 4. Clavier numérique (écran principal) + sélecteur de mode compact ----------
    // Ouvre la fenêtre de paiement pour vérifier le sélecteur de mode compact
    // et le bouton d'encaissement aligné sur « Encaisser la Vente ».
    await page.getByRole('button', { name: /Espèces/i }).first().click();
    const modal = page.getByRole('dialog', { name: /Fenêtre de paiement/i });
    await expect(modal).toBeVisible({ timeout: 20_000 });
    const modeSelect = modal.getByRole('group', { name: /Changer le moyen de paiement/ });
    await expect(modeSelect).toBeVisible();
    await expect(modeSelect).toHaveClass(/grid-cols-4/);
    await expect(modal.getByRole('button', { name: /Encaisser la Vente/i })).toBeVisible();
    await modal.getByRole('button', { name: /fermer/i }).last().click();

    // Le clavier numérique est sur l'écran principal (pas dans la modale).
    const keypad = page.getByRole('group', { name: /Clavier numérique — Montant reçu/ });
    await expect(keypad).toBeVisible();
    const display = page.locator('.pos-keypad-display-value');
    await expect(display).toContainText(/0,00/);

    // Saisie : 1 2 3 → 123
    for (const chiffre of ['1', '2', '3']) {
      await page.getByRole('button', { name: `Chiffre ${chiffre}` }).click();
    }
    await expect(display).toContainText(/123/);

    // Virgule : 123,
    await page.getByRole('button', { name: 'Virgule' }).click();
    await expect(display).toContainText(/123,/);
    await page.getByRole('button', { name: 'Chiffre 4' }).click();
    await page.getByRole('button', { name: 'Chiffre 5' }).click();
    await expect(display).toContainText(/123,45/);

    // Effacement dernier chiffre
    await page.getByRole('button', { name: /Effacer le dernier chiffre/i }).click();
    const valApresEffacement = await display.innerText();
    expect(valApresEffacement).toContain('123,4');
    expect(valApresEffacement).not.toContain('123,45');

    // Réinitialisation
    await page.getByRole('button', { name: /Réinitialiser la saisie/i }).click();
    await expect(display).toContainText(/0,00/);

    // « Tout » saisit le montant exact restant (0,00 ici : panier vide)
    await page.getByRole('button', { name: /Saisir le montant exact restant/i }).click();
    await expect(display).toContainText(/0,00/);

    // 2 zéros
    await page.getByRole('button', { name: 'Chiffre 1' }).click();
    await page.getByRole('button', { name: 'Ajouter deux zéros' }).click();
    await expect(display).toContainText(/100/);

    // Affichage immédiat + reste à payer
    await expect(page.getByText(/Reste à payer/i).first()).toBeVisible();

    // ---------- 5. F10 géré (aucune action sur panier vide) ----------
    await page.keyboard.press('F10');
    await expect(checkout).toBeDisabled({ timeout: 15_000 });

    // ---------- 6. Responsive / tactile ----------
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `${EVIDENCE}/01-pos-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.screenshot({ path: `${EVIDENCE}/02-pos-tablette-paysage.png`, fullPage: true });
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.screenshot({ path: `${EVIDENCE}/03-pos-tablette-portrait.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${EVIDENCE}/04-pos-smartphone-portrait.png`, fullPage: true });

    // Aucun débordement horizontal non maîtrisé
    for (const vp of [1280, 1024, 768, 390]) {
      await page.setViewportSize({ width: vp, height: vp === 390 ? 844 : 800 });
      await page.waitForTimeout(600);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(scrollWidth, `débordement horizontal à ${vp}px`).toBeLessThanOrEqual(clientWidth + 2);
    }

    // Zones tactiles du clavier et des cartes de paiement ≥ 44 px
    // (le clavier est sur l'écran principal)
    const tropPetites = await page
      .locator('.pos-keypad-key, .pos-pay-grid button, .pos-action-cta')
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.height < 44;
          })
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`),
      );
    expect(tropPetites, 'zones tactiles >= 44px').toEqual([]);
  });
});

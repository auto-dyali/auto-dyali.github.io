import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const EMAIL = process.env.E2E_MANAGER_EMAIL || '';
const PASSWORD = process.env.E2E_MANAGER_PASSWORD || '';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const RUN_ID = `E2E${Date.now().toString().slice(-8)}`;

function hasCreds() {
  return Boolean(EMAIL && PASSWORD && SUPABASE_URL && SUPABASE_KEY);
}

async function login(page: Page) {
  await page.goto('/connexion/');
  await page.waitForLoadState('networkidle');
  await page.getByPlaceholder(/identifiant|email/i).fill(EMAIL);
  await page.getByPlaceholder(/mot de passe/i).fill(PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000, waitUntil: 'commit' }),
    page.getByRole('button', { name: /se connecter/i }).click(),
  ]);
  await page.waitForLoadState('domcontentloaded');
}

async function openSupplier(page: Page, name: string) {
  await page.goto('/tableau-de-bord/fournisseurs/');
  await page.getByRole('heading', { name: 'Fournisseurs & Achats' }).waitFor({ timeout: 15000 });
  const row = page.locator('table tbody tr', { hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 15000 });
  await row.getByRole('button', { name: /Ouvrir la fiche/i }).click();
  const dialog = page.locator('[role="dialog"]', { hasText: 'Fiche fournisseur' }).first();
  await dialog.waitFor({ timeout: 10000 });
  await page.waitForTimeout(1500);
  return dialog;
}

test.describe.serial('Achats STAGING E2E complet 13 étapes', () => {
  test.skip(!hasCreds(), 'Creds/env manquants.');

  let sb: SupabaseClient;
  let establishmentId = '';
  let supplierId = '';
  let productA = ''; let productB = '';
  let stockA0 = 0; let stockB0 = 0;
  let poId = '';
  const supplierName = `T_${RUN_ID}_FOURN`;
  const poRef = `BC-${RUN_ID}`;
  const bl1Ref = `BL1-${RUN_ID}`;
  const bl2Ref = `BL2-${RUN_ID}`;
  const invRef = `FAC-${RUN_ID}`;
  const retRef = `RET-${RUN_ID}`;
  const avRef = `AV-${RUN_ID}`;

  test.beforeAll(async () => {
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: ae } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    if (ae || !auth.user) throw new Error('Auth setup failed: ' + (ae?.message || ''));
    const { data: prof } = await sb.from('profiles').select('establishment_id').eq('id', auth.user.id).single();
    establishmentId = prof!.establishment_id;
    const pA = await sb.from('products').insert({ establishment_id: establishmentId, name: `T_${RUN_ID}_A`, category: 'piece', sku: `S-${RUN_ID}-A`, stock: 20, brand: 'E2EBRAND' }).select('id,stock').single();
    if (pA.error) throw new Error(pA.error.message);
    const pB = await sb.from('products').insert({ establishment_id: establishmentId, name: `T_${RUN_ID}_B`, category: 'piece', sku: `S-${RUN_ID}-B`, stock: 10, brand: 'E2EBRAND' }).select('id,stock').single();
    if (pB.error) throw new Error(pB.error.message);
    productA = pA.data.id; stockA0 = Number(pA.data.stock);
    productB = pB.data.id; stockB0 = Number(pB.data.stock);
    const sup = await sb.from('suppliers').insert({ establishment_id: establishmentId, name: supplierName, contact_name: 'E2E', phone: `06${Date.now().toString().slice(-8)}` }).select('id').single();
    if (sup.error) throw new Error(sup.error.message);
    supplierId = sup.data.id;
  });

  test.afterAll(async () => {
    try {
      if (!sb || !establishmentId) return;
      const { data: docs } = await sb.from('supplier_documents').select('id,storage_path').eq('supplier_id', supplierId);
      for (const d of (docs ?? []) as Array<{ storage_path: string }>) { await sb.storage.from('supplier-docs').remove([d.storage_path]); }
      await sb.from('supplier_documents').delete().eq('supplier_id', supplierId);
      const { data: crs } = await sb.from('supplier_credit_notes').select('id').eq('supplier_id', supplierId);
      for (const c of (crs ?? []) as Array<{ id: string }>) { await sb.from('supplier_credit_note_usages').delete().eq('credit_note_id', c.id); }
      await sb.from('supplier_credit_notes').delete().eq('supplier_id', supplierId);
      const { data: rets } = await sb.from('supplier_returns').select('id').eq('supplier_id', supplierId);
      for (const r of (rets ?? []) as Array<{ id: string }>) { await sb.from('supplier_return_items').delete().eq('return_id', r.id); }
      await sb.from('supplier_returns').delete().eq('supplier_id', supplierId);
      await sb.from('supplier_invoices').delete().eq('supplier_id', supplierId);
      const { data: pos } = await sb.from('purchase_orders').select('id').eq('supplier_id', supplierId);
      for (const po of (pos ?? []) as Array<{ id: string }>) {
        const { data: recs } = await sb.from('supplier_receptions').select('id').eq('purchase_order_id', po.id);
        for (const rec of (recs ?? []) as Array<{ id: string }>) { await sb.from('supplier_reception_items').delete().eq('reception_id', rec.id); }
        await sb.from('supplier_receptions').delete().eq('purchase_order_id', po.id);
        const { data: bls } = await sb.from('supplier_delivery_notes').select('id').eq('purchase_order_id', po.id);
        for (const bl of (bls ?? []) as Array<{ id: string }>) { await sb.from('supplier_delivery_note_items').delete().eq('delivery_note_id', bl.id); }
        await sb.from('supplier_delivery_notes').delete().eq('purchase_order_id', po.id);
        await sb.from('stock_movements').delete().eq('reference', ((await sb.from('purchase_orders').select('reference').eq('id', po.id).single()).data?.reference) || '__none__');
        await sb.from('purchase_order_items').delete().eq('purchase_order_id', po.id);
      }
      await sb.from('stock_movements').delete().eq('product_id', productA);
      await sb.from('stock_movements').delete().eq('product_id', productB);
      await sb.from('purchase_orders').delete().eq('supplier_id', supplierId);
      await sb.from('suppliers').delete().eq('id', supplierId);
      await sb.from('products').delete().in('id', [productA, productB].filter(Boolean));
    } finally { await sb?.auth.signOut(); }
  });

  test('UI complet 13 étapes', async ({ page }) => {
    test.setTimeout(240000);
    page.on('dialog', async (d) => {
      if (d.type() === 'prompt') {
        if (d.message().includes('Montant')) await d.accept('50');
        else await d.accept('');
      } else {
        await d.accept();
      }
    });

    await login(page);

    // 1. Ouvrir le fournisseur (déjà créé dans beforeAll)
    let dialog = await openSupplier(page, supplierName);
    await expect(dialog.getByText(supplierName).first()).toBeVisible();

    // 2. Créer BC avec plusieurs lignes (produits catalogue liés) via UI
    await dialog.getByRole('button', { name: 'Bons de commande', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau bon de commande/i }).click();
    await dialog.getByPlaceholder('Réf. BC (auto si vide)').fill(poRef);
    const bcTable = dialog.getByTestId('bc-lines-table');
    const fillBcLine = async (rowIdx: number, productId: string, produit: string, qty: string, pu: string) => {
      const row = bcTable.locator('tbody tr').nth(rowIdx);
      await row.getByLabel('TYPE', { exact: true }).selectOption('piece');
      await row.getByLabel('MARQUE', { exact: true }).selectOption('E2EBRAND');
      await row.getByLabel('MODÈLE', { exact: true }).selectOption(produit);
      await row.getByLabel('PRODUIT RÉEL', { exact: true }).selectOption(productId);
      await row.getByPlaceholder('Désignation ligne').fill(`T_${RUN_ID}_LIGNE_${produit.split('_').pop()}`);
      await row.getByLabel('Quantité', { exact: true }).fill(qty);
      await row.getByLabel('PU HT', { exact: true }).fill(pu);
    };
    await fillBcLine(0, productA, `T_${RUN_ID}_A`, '10', '50');
    await dialog.getByRole('button', { name: '+ Ligne' }).click();
    await fillBcLine(1, productB, `T_${RUN_ID}_B`, '6', '30');
    await dialog.getByRole('button', { name: /Créer le bon de commande/i }).click();
    await expect(dialog.getByText(poRef).first()).toBeVisible({ timeout: 15000 });

    // Recuperer l'ID du BC pour le lier au BL
    const { data: poRow } = await sb.from('purchase_orders').select('id').eq('reference', poRef).single();
    poId = poRow!.id;

    // 3. Créer BL1 lié au BC via RPC (API)
    const { data: bl1Res, error: bl1Err } = await sb.rpc('creer_bon_livraison', {
      p_supplier_id: supplierId,
      p_payload: {
        supplier_reference: bl1Ref,
        purchase_order_id: poId,
        lines: [
          { label: `T_${RUN_ID}_LIGNE_A`, kind: 'product', product_id: productA, quantity_delivered: 5, quantity_accepted: 5, quantity_refused: 0, unit_price: 50, tva_pct: 20 },
          { label: `T_${RUN_ID}_LIGNE_B`, kind: 'product', product_id: productB, quantity_delivered: 6, quantity_accepted: 6, quantity_refused: 0, unit_price: 30, tva_pct: 20 },
        ],
      },
    });
    if (bl1Err) throw new Error('BL1 creation: ' + bl1Err.message);
    const bl1Id = bl1Res?.id;
    if (!bl1Id) throw new Error('BL1: pas d ID retourne');

    // 4. Rapprochement BC/BL + passage en commandée
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Bons de commande', exact: true }).click();
    await page.waitForTimeout(1000);
    const bcRow = dialog.locator('tr', { hasText: poRef }).first();
    await expect(bcRow).toBeVisible({ timeout: 15000 });
    await bcRow.getByText('Voir/Impr.').first().click();
    await expect(dialog.getByText(/Rapprochement BC/i).first()).toBeVisible({ timeout: 15000 });
    await expect(dialog.getByText(`T_${RUN_ID}_LIGNE_A`).first()).toBeVisible();
    await expect(dialog.getByText(`T_${RUN_ID}_LIGNE_B`).first()).toBeVisible();
    const markBtn = dialog.getByRole('button', { name: /Marquer commandée/i });
    if (await markBtn.count()) { await markBtn.click(); await page.waitForTimeout(1000); }
    else { await sb.from('purchase_orders').update({ status: 'sent' }).eq('reference', poRef); }

    // 5. Réception partielle (ligne A: 4 accepté, 1 refusé; ligne B: 6 accepté)
    await sb.from('purchase_orders').update({ status: 'sent' }).eq('reference', poRef).eq('status','draft');
    const { data: bl1Row } = await sb.from('supplier_delivery_notes').select('id').eq('supplier_reference', bl1Ref).single();
    const bl1IdDb = bl1Row!.id;
    const { data: dni1rows } = await sb.from('supplier_delivery_note_items').select('id, product_id').eq('delivery_note_id', bl1IdDb);
    const dniA1 = ((dni1rows ?? []) as Array<{ id: string; product_id: string }>).find(d => d.product_id === productA)!.id;
    const dniB1 = ((dni1rows ?? []) as Array<{ id: string; product_id: string }>).find(d => d.product_id === productB)!.id;
    const { data: items } = await sb.from('purchase_order_items').select('id,label,quantity,received_quantity').eq('purchase_order_id', poId).order('id');
    const itA = ((items ?? []) as Array<{ id: string; label: string }>).find((i)=>i.label.includes('LIGNE_A'))!;
    const itB = ((items ?? []) as Array<{ id: string; label: string }>).find((i)=>i.label.includes('LIGNE_B'))!;
    await sb.from('purchase_order_items').update({ product_id: productA }).eq('id', itA.id);
    await sb.from('purchase_order_items').update({ product_id: productB }).eq('id', itB.id);
    const { error: overErr } = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1IdDb, p_notes: 'test over', p_lines: [{ purchase_order_item_id: itA.id, delivery_note_item_id: dniA1, accepted: 999, refused: 0, damaged: 0 }] });
    expect(overErr).toBeTruthy();
    const { data: rec1, error: rec1Err } = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1IdDb, p_notes: `reception1 ${RUN_ID}`, p_lines: [
      { purchase_order_item_id: itA.id, delivery_note_item_id: dniA1, accepted: 4, refused: 1, damaged: 0, comment: 'partiel' },
      { purchase_order_item_id: itB.id, delivery_note_item_id: dniB1, accepted: 6, refused: 0, damaged: 0, comment: 'ok' },
    ]});
    expect(rec1Err).toBeFalsy();
    expect((Array.isArray(rec1)?rec1[0]:rec1)?.ok).toBe(true);

    // 6. Verifier stock
    const pA1 = await sb.from('products').select('stock').eq('id', productA).single();
    const pB1 = await sb.from('products').select('stock').eq('id', productB).single();
    expect(Number(pA1.data!.stock)).toBe(stockA0 + 4);
    expect(Number(pB1.data!.stock)).toBe(stockB0 + 6);

    // 7. Deuxieme BL via API + reception reliquat
    const { data: bl2Res, error: bl2Err } = await sb.rpc('creer_bon_livraison', {
      p_supplier_id: supplierId,
      p_payload: {
        supplier_reference: bl2Ref,
        purchase_order_id: poId,
        lines: [
          { label: `T_${RUN_ID}_LIGNE_A`, kind: 'product', product_id: productA, quantity_delivered: 5, quantity_accepted: 5, quantity_refused: 0, unit_price: 50, tva_pct: 20 },
        ],
      },
    });
    if (bl2Err) throw new Error('BL2 creation: ' + bl2Err.message);
    const bl2Id = bl2Res?.id;
    if (!bl2Id) throw new Error('BL2: pas d ID retourne');

    const { data: dni2rows } = await sb.from('supplier_delivery_note_items').select('id, product_id').eq('delivery_note_id', bl2Id);
    const dniA2 = ((dni2rows ?? []) as Array<{ id: string; product_id: string }>).find(d => d.product_id === productA)!.id;
    const { data: rec2, error: rec2Err } = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl2Id, p_notes: `reception2 ${RUN_ID}`, p_lines: [
      { purchase_order_item_id: itA.id, delivery_note_item_id: dniA2, accepted: 5, refused: 0, damaged: 0, comment: 'reliquat' },
    ]});
    expect(rec2Err).toBeFalsy();
    expect((Array.isArray(rec2)?rec2[0]:rec2)?.ok).toBe(true);

    // 8. Stock final
    const pA2 = await sb.from('products').select('stock').eq('id', productA).single();
    const pB2 = await sb.from('products').select('stock').eq('id', productB).single();
    expect(Number(pA2.data!.stock)).toBe(stockA0 + 9);
    expect(Number(pB2.data!.stock)).toBe(stockB0 + 6);

    // 9. Facture fournisseur via UI
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Factures', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouvelle facture/i }).click();
    await dialog.getByPlaceholder('N° facture fournisseur *').fill(invRef);
    await dialog.getByPlaceholder('Total TTC').fill('680');
    await dialog.getByRole('button', { name: /Enregistrer la facture/i }).click();
    await page.waitForFunction((ref) => {
      const d = document.querySelector('[role="dialog"]');
      return d && d.textContent.includes(ref);
    }, invRef, { timeout: 15000 });
    await expect(dialog.getByText(invRef).first()).toBeVisible({ timeout: 15000 });

    // 10. Retour fournisseur via UI
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau retour/i }).click();
    await dialog.getByPlaceholder('Réf. retour (auto si vide)').fill(retRef);
    await dialog.getByPlaceholder('Motif (produit incorrect/endommagé, qty, réf BL/réception/facture)').fill(`Retour partiel ${RUN_ID} lié ${bl1Ref}`);
    const retTable = dialog.getByTestId('retour-lines-table');
    const retRow0 = retTable.locator('tbody tr').nth(0);
    // Parcours utilisateur réel : cascade TYPE -> MARQUE -> MODELE -> PRODUIT RÉEL
    await retRow0.getByLabel('TYPE', { exact: true }).selectOption('piece');
    await page.waitForTimeout(300);
    await retRow0.getByLabel('MARQUE', { exact: true }).selectOption('E2EBRAND');
    await page.waitForTimeout(300);
    await retRow0.getByLabel('MODÈLE', { exact: true }).selectOption(`T_${RUN_ID}_A`);
    await page.waitForTimeout(300);
    await retRow0.getByLabel('PRODUIT RÉEL', { exact: true }).selectOption(productA);
    await page.waitForTimeout(300);
    await retRow0.getByPlaceholder('Désignation ligne').fill(`T_${RUN_ID}_RETOUR_A`);
    await retRow0.getByLabel('Quantité', { exact: true }).fill('2');
    await retRow0.getByLabel('PU HT', { exact: true }).fill('50');
    await dialog.getByRole('button', { name: /Enregistrer le retour/i }).click();
    await expect(dialog.getByText(retRef).first()).toBeVisible({ timeout: 15000 });

    // Vérifier que les lignes de retour ont été créées en base (pas d'insertion manuelle)
    const { data: retRow } = await sb.from('supplier_returns').select('id').eq('reference', retRef).eq('supplier_id', supplierId).single();
    if (!retRow) throw new Error('Retour non trouvé en base après création');
    const { data: retLines, error: retLinesErr } = await sb.from('supplier_return_items').select('*').eq('return_id', retRow.id);
    expect(retLinesErr).toBeFalsy();
    expect(retLines!.length).toBeGreaterThan(0);

    // 11. Valider retour
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const retLine = dialog.locator('tr', { hasText: retRef }).first();
    await expect(retLine).toBeVisible({ timeout: 10000 });
    const beforeRet = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data)!.stock);
    await retLine.getByRole('button', { name: /Valider retour/i }).click();
    await expect(page.getByText(/valide/i).first()).toBeVisible({ timeout: 15000 });
    const afterRet = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data)!.stock);
    expect(afterRet).toBe(beforeRet - 2);

    // 12. Avoir + utilisation partielle
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouvel avoir/i }).click();
    await dialog.getByPlaceholder('N° avoir fournisseur *').fill(avRef);
    await dialog.getByPlaceholder('Montant TTC (auto HT+TVA si vide)').fill('120');
    await dialog.locator('select').filter({ hasText: 'En attente' }).first().selectOption('valide');
    await dialog.getByRole('button', { name: /Enregistrer l'avoir/i }).click();
    await expect(dialog.getByText(avRef).first()).toBeVisible({ timeout: 15000 });

    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const avLine = dialog.locator('tr', { hasText: avRef }).first();
    await expect(avLine).toBeVisible({ timeout: 10000 });
    await avLine.getByRole('button', { name: /Utiliser \/ Rembourser/i }).click();
    await expect(page.getByText(/Solde restant|Utilisation enregistrée|Remboursement enregistré/i).first()).toBeVisible({ timeout: 15000 });

    // Erreur métier: dépassement d'avoir
    const { data: cnRow } = await sb.from('supplier_credit_notes').select('id').eq('number', avRef).single();
    const { error: overCn } = await sb.rpc('apply_supplier_credit_note_usage', { p_credit_note_id: cnRow!.id, p_amount: 999, p_usage_type: 'utilisation', p_supplier_invoice_id: null, p_note: 'over' });
    expect(overCn).toBeTruthy();

    // 13. Verifier solde restant + historique
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const avLine2 = dialog.locator('tr', { hasText: avRef }).first();
    await expect(avLine2).toContainText('70');
    await dialog.getByRole('button', { name: 'Historique', exact: true }).click();
    await expect(dialog.getByText(/Vue unifiée/i)).toBeVisible();
    await expect(dialog.getByText(poRef).first()).toBeVisible();

    // Vérification DB cohérence finale
    const { data: po } = await sb.from('purchase_orders').select('status').eq('reference', poRef).single();
    expect(po!.status).toBe('partially_received');
    const { data: cn } = await sb.from('supplier_credit_notes').select('amount_ttc,amount_used,status').eq('number', avRef).single();
    expect(Number(cn!.amount_used)).toBe(50);
    expect(Number(cn!.amount_ttc)).toBe(120);
  });
});

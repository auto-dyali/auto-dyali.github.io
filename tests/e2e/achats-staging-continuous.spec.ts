import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const EMAIL = process.env.E2E_MANAGER_EMAIL || '';
const PASSWORD = process.env.E2E_MANAGER_PASSWORD || '';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const RUN = `C${Date.now().toString().slice(-7)}`;

function hasCreds() { return Boolean(EMAIL && PASSWORD && SUPABASE_URL && SUPABASE_KEY); }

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

test.describe.serial('Achats STAGING parcours continu (1-14)', () => {
  test.skip(!hasCreds(), 'Creds/env manquants.');

  let sb: SupabaseClient;
  let establishmentId = '';
  let supplierId = '';
  let productA = ''; let productB = '';
  let stockA0 = 0; let stockB0 = 0;
  let poId = '';
  const supplierName = `T_${RUN}_FOURN`;
  const poRef = `BC-${RUN}`;
  const bl1Ref = `BL1-${RUN}`;
  const bl2Ref = `BL2-${RUN}`;
  const invRef = `FAC-${RUN}`;
  const retRef = `RET-${RUN}`;
  const avRef = `AV-${RUN}`;

  test.beforeAll(async () => {
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: ae } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    if (ae || !auth.user) throw new Error('Auth setup failed: ' + (ae?.message || ''));
    const { data: prof } = await sb.from('profiles').select('establishment_id').eq('id', auth.user.id).single();
    establishmentId = prof!.establishment_id;
    const pA = await sb.from('products').insert({ establishment_id: establishmentId, name: `T_${RUN}_A`, category: 'piece', sku: `SKU-${RUN}-A`, stock: 20, brand: 'E2EBRAND' }).select('id,stock').single();
    if (pA.error) throw new Error('pA: ' + pA.error.message);
    const pB = await sb.from('products').insert({ establishment_id: establishmentId, name: `T_${RUN}_B`, category: 'piece', sku: `SKU-${RUN}-B`, stock: 10, brand: 'E2EBRAND' }).select('id,stock').single();
    if (pB.error) throw new Error('pB: ' + pB.error.message);
    productA = pA.data.id; stockA0 = Number(pA.data.stock);
    productB = pB.data.id; stockB0 = Number(pB.data.stock);
    const sup = await sb.from('suppliers').insert({ establishment_id: establishmentId, name: supplierName, contact_name: 'E2E', phone: `06${Date.now().toString().slice(-8)}` }).select('id').single();
    if (sup.error) throw new Error(sup.error.message);
    supplierId = sup.data.id;
  });

  test.afterAll(async () => {
    try {
      if (!sb || !establishmentId) return;
      const { data: sups } = await sb.from('suppliers').select('id').eq('name', supplierName);
      for (const s of (sups ?? []) as Array<{ id: string }>) {
        const supplierId2 = s.id;
        const { data: docs } = await sb.from('supplier_documents').select('id,storage_path').eq('supplier_id', supplierId2);
        for (const d of (docs ?? []) as Array<{ storage_path: string }>) await sb.storage.from('supplier-docs').remove([d.storage_path]);
        await sb.from('supplier_documents').delete().eq('supplier_id', supplierId2);
        const { data: crs } = await sb.from('supplier_credit_notes').select('id').eq('supplier_id', supplierId2);
        for (const c of (crs ?? []) as Array<{ id: string }>) await sb.from('supplier_credit_note_usages').delete().eq('credit_note_id', c.id);
        await sb.from('supplier_credit_notes').delete().eq('supplier_id', supplierId2);
        const { data: rets } = await sb.from('supplier_returns').select('id').eq('supplier_id', supplierId2);
        for (const r of (rets ?? []) as Array<{ id: string }>) await sb.from('supplier_return_items').delete().eq('return_id', r.id);
        await sb.from('supplier_returns').delete().eq('supplier_id', supplierId2);
        await sb.from('supplier_invoices').delete().eq('supplier_id', supplierId2);
        const { data: pos } = await sb.from('purchase_orders').select('id').eq('supplier_id', supplierId2);
        for (const po of (pos ?? []) as Array<{ id: string }>) {
          const { data: recs } = await sb.from('supplier_receptions').select('id').eq('purchase_order_id', po.id);
          for (const rec of (recs ?? []) as Array<{ id: string }>) await sb.from('supplier_reception_items').delete().eq('reception_id', rec.id);
          await sb.from('supplier_receptions').delete().eq('purchase_order_id', po.id);
          const { data: bls } = await sb.from('supplier_delivery_notes').select('id').eq('purchase_order_id', po.id);
          for (const bl of (bls ?? []) as Array<{ id: string }>) await sb.from('supplier_delivery_note_items').delete().eq('delivery_note_id', bl.id);
          await sb.from('supplier_delivery_notes').delete().eq('purchase_order_id', po.id);
          await sb.from('purchase_order_items').delete().eq('purchase_order_id', po.id);
        }
        await sb.from('stock_movements').delete().eq('product_id', productA);
        await sb.from('stock_movements').delete().eq('product_id', productB);
        await sb.from('purchase_orders').delete().eq('supplier_id', supplierId2);
        await sb.from('suppliers').delete().eq('id', supplierId2);
      }
      await sb.from('products').delete().in('id', [productA, productB].filter(Boolean));
    } finally { await sb?.auth.signOut(); }
  });

  test('parcours continu 1-14', async ({ page }) => {
    test.setTimeout(300000);
    page.on('dialog', async (d) => {
      if (d.type() === 'prompt') await d.accept('50'); else await d.accept();
    });

    await login(page);

    // Ouvrir le fournisseur (déjà créé dans beforeAll via l'API)
    let dialog = await openSupplier(page, supplierName);

    // 2) Créer BC multi-lignes produits catalogue (UI)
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
      await row.getByPlaceholder('Désignation ligne').fill(`T_${RUN}_LIGNE_${produit.split('_').pop()}`);
      await row.getByLabel('Quantité', { exact: true }).fill(qty);
      await row.getByLabel('PU HT', { exact: true }).fill(pu);
    };
    await fillBcLine(0, productA, `T_${RUN}_A`, '10', '50');
    await dialog.getByRole('button', { name: '+ Ligne' }).click();
    await fillBcLine(1, productB, `T_${RUN}_B`, '6', '30');
    await dialog.getByRole('button', { name: /Créer le bon de commande/i }).click();
    await expect(dialog.getByText(poRef).first()).toBeVisible({ timeout: 15000 });

    // 3) Vérifier product_id persistés
    const { data: poRow } = await sb.from('purchase_orders').select('id').eq('reference', poRef).single();
    poId = poRow!.id;
    const { data: items } = await sb.from('purchase_order_items').select('id,label,product_id,quantity').eq('purchase_order_id', poId).order('id');
    const itA = ((items ?? []) as Array<{ id: string; label: string; product_id?: string }>).find((i) => i.label.includes('LIGNE_A'))!;
    const itB = ((items ?? []) as Array<{ id: string; label: string; product_id?: string }>).find((i) => i.label.includes('LIGNE_B'))!;
    expect(itA.product_id).toBe(productA);
    expect(itB.product_id).toBe(productB);

    // 4) Créer BL1 et BL2 liés au BC via RPC (API)
    const { data: bl1Res, error: bl1Err } = await sb.rpc('creer_bon_livraison', {
      p_supplier_id: supplierId,
      p_payload: {
        supplier_reference: bl1Ref,
        purchase_order_id: poId,
        lines: [
          { label: `T_${RUN}_LIGNE_A`, kind: 'product', product_id: productA, quantity_delivered: 5, quantity_accepted: 5, quantity_refused: 0, unit_price: 50, tva_pct: 20 },
          { label: `T_${RUN}_LIGNE_B`, kind: 'product', product_id: productB, quantity_delivered: 6, quantity_accepted: 6, quantity_refused: 0, unit_price: 30, tva_pct: 20 },
        ],
      },
    });
    if (bl1Err) throw new Error('BL1 creation: ' + bl1Err.message);
    const bl1Id = bl1Res?.id;
    if (!bl1Id) throw new Error('BL1: pas d ID');

    const { data: bl2Res, error: bl2Err } = await sb.rpc('creer_bon_livraison', {
      p_supplier_id: supplierId,
      p_payload: {
        supplier_reference: bl2Ref,
        purchase_order_id: poId,
        lines: [
          { label: `T_${RUN}_LIGNE_A`, kind: 'product', product_id: productA, quantity_delivered: 5, quantity_accepted: 5, quantity_refused: 0, unit_price: 50, tva_pct: 20 },
        ],
      },
    });
    if (bl2Err) throw new Error('BL2 creation: ' + bl2Err.message);
    const bl2Id = bl2Res?.id;
    if (!bl2Id) throw new Error('BL2: pas d ID');

    // 5) Rapprochement (UI)
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Bons de commande', exact: true }).click();
    await page.waitForTimeout(1000);
    const bcRow = dialog.locator('tr', { hasText: poRef }).first();
    await expect(bcRow).toBeVisible({ timeout: 15000 });
    await bcRow.getByText('Voir/Impr.').first().click();
    await expect(dialog.getByText(/Rapprochement BC/i).first()).toBeVisible({ timeout: 15000 });
    await expect(dialog.getByText(`T_${RUN}_LIGNE_A`).first()).toBeVisible();
    const markBtn = dialog.getByRole('button', { name: /Marquer commandée/i });
    if (await markBtn.count()) { await markBtn.click(); await page.waitForTimeout(1000); }
    else { await sb.from('purchase_orders').update({ status: 'sent' }).eq('reference', poRef); }

    // 6) Réception partielle (réelle RPC v2) + contrôle sur-quantité
    const { data: bl1 } = await sb.from('supplier_delivery_notes').select('id').eq('supplier_reference', bl1Ref).single();
    const bl1IdDb = bl1!.id;
    const { data: dni1rows } = await sb.from('supplier_delivery_note_items').select('id, product_id').eq('delivery_note_id', bl1IdDb);
    const dniA1 = ((dni1rows ?? []) as Array<{ id: string; product_id: string }>).find(d => d.product_id === productA)!.id;
    const dniB1 = ((dni1rows ?? []) as Array<{ id: string; product_id: string }>).find(d => d.product_id === productB)!.id;
    const over = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1IdDb, p_notes: `over ${RUN}`, p_lines: [{ purchase_order_item_id: itA.id, delivery_note_item_id: dniA1, accepted: 999, refused: 0, damaged: 0 }] });
    expect(over.error).toBeTruthy();
    const rec1 = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1IdDb, p_notes: `rec1 ${RUN}`, p_lines: [
      { purchase_order_item_id: itA.id, delivery_note_item_id: dniA1, accepted: 4, refused: 1, damaged: 0, comment: 'partiel' },
      { purchase_order_item_id: itB.id, delivery_note_item_id: dniB1, accepted: 6, refused: 0, damaged: 0, comment: 'ok' },
    ]});
    expect(rec1.error).toBeFalsy();
    expect((Array.isArray(rec1.data)?rec1.data[0]:rec1.data)?.ok).toBe(true);

    // 7) Vérifier stock
    const sA1 = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data)!.stock);
    const sB1 = Number(((await sb.from('products').select('stock').eq('id', productB).single()).data)!.stock);
    expect(sA1).toBe(stockA0 + 4);
    expect(sB1).toBe(stockB0 + 6);

    // 8) Deuxième réception reliquat (BL2)
    const { data: bl2 } = await sb.from('supplier_delivery_notes').select('id').eq('supplier_reference', bl2Ref).single();
    const bl2IdDb = bl2!.id;
    const { data: dni2rows } = await sb.from('supplier_delivery_note_items').select('id, product_id').eq('delivery_note_id', bl2IdDb);
    const dniA2 = ((dni2rows ?? []) as Array<{ id: string; product_id: string }>).find(d => d.product_id === productA)!.id;
    const dup = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1IdDb, p_notes: `dup ${RUN}`, p_lines: [] });
    expect(dup.error).toBeTruthy();
    const rec2 = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl2IdDb, p_notes: `rec2 ${RUN}`, p_lines: [
      { purchase_order_item_id: itA.id, delivery_note_item_id: dniA2, accepted: 5, refused: 0, damaged: 0, comment: 'reliquat' },
    ]});
    expect(rec2.error).toBeFalsy();
    expect((Array.isArray(rec2.data)?rec2.data[0]:rec2.data)?.ok).toBe(true);

    const sA2 = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data)!.stock);
    const sB2 = Number(((await sb.from('products').select('stock').eq('id', productB).single()).data)!.stock);
    expect(sA2).toBe(stockA0 + 9);
    expect(sB2).toBe(stockB0 + 6);

    // 9) Facture UI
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

    // 10) Retour partiel (UI)
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau retour/i }).click();
    await dialog.getByPlaceholder('Réf. retour (auto si vide)').fill(retRef);
    await dialog.getByPlaceholder('Motif (produit incorrect/endommagé, qty, réf BL/réception/facture)').fill(`Retour ${RUN} BL ${bl1Ref}`);
    const retTable = dialog.getByTestId('retour-lines-table');
    const retRow0 = retTable.locator('tbody tr').nth(0);
    // Parcours utilisateur réel : cascade TYPE -> MARQUE -> MODELE -> PRODUIT RÉEL
    await retRow0.getByLabel('TYPE', { exact: true }).selectOption('piece');
    await page.waitForTimeout(300);
    await retRow0.getByLabel('MARQUE', { exact: true }).selectOption('E2EBRAND');
    await page.waitForTimeout(300);
    await retRow0.getByLabel('MODÈLE', { exact: true }).selectOption(`T_${RUN}_A`);
    await page.waitForTimeout(300);
    await retRow0.getByLabel('PRODUIT RÉEL', { exact: true }).selectOption(productA);
    await page.waitForTimeout(300);
    await retRow0.getByPlaceholder('Désignation ligne').fill(`T_${RUN}_RET_A`);
    await retRow0.getByLabel('Quantité', { exact: true }).fill('2');
    await retRow0.getByLabel('PU HT', { exact: true }).fill('50');
    await dialog.getByRole('button', { name: /Enregistrer le retour/i }).click();
    await expect(dialog.getByText(retRef).first()).toBeVisible({ timeout: 15000 });

    // Vérifier que les lignes de retour ont été créées en base (pas d'insertion manuelle)
    const { data: retRow } = await sb.from('supplier_returns').select('id').eq('reference', retRef).single();
    if (!retRow) throw new Error('Retour non trouvé en base après création');
    const { data: retLines, error: retLinesErr } = await sb.from('supplier_return_items').select('*').eq('return_id', retRow.id);
    expect(retLinesErr).toBeFalsy();
    expect(retLines!.length).toBeGreaterThan(0);

    // 11) Valider retour + sortie stock
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const retLine = dialog.locator('tr', { hasText: retRef }).first();
    await expect(retLine).toBeVisible({ timeout: 10000 });
    const beforeRet = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data)!.stock);
    await retLine.getByRole('button', { name: /Valider retour/i }).click();
    await expect(page.getByText(/valide/i).first()).toBeVisible({ timeout: 15000 });
    const afterRet = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data)!.stock);
    expect(afterRet).toBe(beforeRet - 2);

    // 12) Avoir + utilisation partielle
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
    const { data: avDb } = await sb.from('supplier_credit_notes').select('amount_ttc,amount_used').eq('number', avRef).single();
    expect(Number(avDb!.amount_used)).toBe(50);
    expect(Number(avDb!.amount_ttc) - Number(avDb!.amount_used)).toBe(70);

    // 13) Suivi produits
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await expect(dialog.locator('tr', { hasText: avRef }).first()).toContainText('70');
    await dialog.getByRole('button', { name: 'Historique', exact: true }).click();
    await expect(dialog.getByText(/Vue unifiée/i)).toBeVisible();
    await expect(dialog.getByText(poRef).first()).toBeVisible();

    // 14) Documents UI
    const pdfPath = `${establishmentId}/test-e2e/${RUN}.pdf`;
    const imgPath = `${establishmentId}/test-e2e/${RUN}.jpg`;
    const pdf = Buffer.from('%PDF-1.4 test document');
    const jpg = Buffer.from([0xff,0xd8,0xff,0xd9]);
    const up1 = await sb.storage.from('supplier-docs').upload(pdfPath, pdf, { contentType:'application/pdf', upsert:true });
    const up2 = await sb.storage.from('supplier-docs').upload(imgPath, jpg, { contentType:'image/jpeg', upsert:true });
    expect(up1.error).toBeFalsy();
    expect(up2.error).toBeFalsy();
    await sb.from('supplier_documents').insert([
      { establishment_id: establishmentId, supplier_id: (await sb.from('suppliers').select('id').eq('name', supplierName).single()).data!.id, document_type:'facture', related_id: (await sb.from('supplier_invoices').select('id').eq('number', invRef).single()).data!.id, file_name:`${RUN}.pdf`, storage_bucket:'supplier-docs', storage_path:pdfPath, mime_type:'application/pdf', size_bytes: pdf.length },
      { establishment_id: establishmentId, supplier_id: (await sb.from('suppliers').select('id').eq('name', supplierName).single()).data!.id, document_type:'bon_livraison', related_id: bl1IdDb, file_name:`${RUN}.jpg`, storage_bucket:'supplier-docs', storage_path:imgPath, mime_type:'image/jpeg', size_bytes: jpg.length },
    ]);

    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Documents', exact: true }).click();
    await expect(dialog.getByText(`${RUN}.pdf`).first()).toBeVisible({ timeout: 10000 });
    await expect(dialog.getByText(`${RUN}.jpg`).first()).toBeVisible({ timeout: 10000 });
  });
});

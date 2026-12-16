import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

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
  await page.getByRole('heading', { name: 'Fournisseurs & Achats', exact: true }).waitFor({ timeout: 15000 });
  const row = page.locator('table tbody tr', { hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 15000 });
  await row.getByRole('button', { name: /Ouvrir la fiche/i }).click();
  const dialog = page.locator('[role="dialog"]', { hasText: 'Fiche fournisseur' }).first();
  await dialog.waitFor({ timeout: 10000 });
  return dialog;
}

test.describe.serial('Achats STAGING parcours continu (1-14)', () => {
  test.skip(!hasCreds(), 'Creds/env manquants.');

  let sb: any;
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
    establishmentId = (prof as any).establishment_id;
    const pA = await (sb.from('products') as any).insert({ establishment_id: establishmentId, name: `T_${RUN}_A`, category: 'piece', sku: `SKU-${RUN}-A`, stock: 20 }).select('id,stock').single();
    if (pA.error) throw new Error('pA: ' + pA.error.message);
    const pB = await (sb.from('products') as any).insert({ establishment_id: establishmentId, name: `T_${RUN}_B`, category: 'piece', sku: `SKU-${RUN}-B`, stock: 10 }).select('id,stock').single();
    if (pB.error) throw new Error('pB: ' + pB.error.message);
    productA = pA.data.id; stockA0 = Number(pA.data.stock);
    productB = pB.data.id; stockB0 = Number(pB.data.stock);
  });

  test.afterAll(async () => {
    try {
      if (!sb || !establishmentId) return;
      const { data: sups } = await sb.from('suppliers').select('id').eq('name', supplierName);
      for (const s of (sups || []) as any[]) {
        const supplierId2 = s.id;
        const { data: docs } = await sb.from('supplier_documents').select('id,storage_path').eq('supplier_id', supplierId2);
        for (const d of (docs || []) as any[]) await sb.storage.from('supplier-docs').remove([d.storage_path]);
        await sb.from('supplier_documents').delete().eq('supplier_id', supplierId2);
        const { data: crs } = await sb.from('supplier_credit_notes').select('id').eq('supplier_id', supplierId2);
        for (const c of (crs || []) as any[]) await sb.from('supplier_credit_note_usages').delete().eq('credit_note_id', c.id);
        await sb.from('supplier_credit_notes').delete().eq('supplier_id', supplierId2);
        const { data: rets } = await sb.from('supplier_returns').select('id').eq('supplier_id', supplierId2);
        for (const r of (rets || []) as any[]) await sb.from('supplier_return_items').delete().eq('return_id', r.id);
        await sb.from('supplier_returns').delete().eq('supplier_id', supplierId2);
        await sb.from('supplier_invoices').delete().eq('supplier_id', supplierId2);
        const { data: pos } = await sb.from('purchase_orders').select('id').eq('supplier_id', supplierId2);
        for (const po of (pos || []) as any[]) {
          const { data: recs } = await sb.from('supplier_receptions').select('id').eq('purchase_order_id', po.id);
          for (const rec of (recs || []) as any[]) await sb.from('supplier_reception_items').delete().eq('reception_id', rec.id);
          await sb.from('supplier_receptions').delete().eq('purchase_order_id', po.id);
          const { data: bls } = await sb.from('supplier_delivery_notes').select('id').eq('purchase_order_id', po.id);
          for (const bl of (bls || []) as any[]) await sb.from('supplier_delivery_note_items').delete().eq('delivery_note_id', bl.id);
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

    // 1) Créer fournisseur (UI)
    await page.goto('/tableau-de-bord/fournisseurs/');
    await page.getByRole('heading', { name: 'Fournisseurs & Achats', exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Nouveau fournisseur/i }).click();
    await page.getByPlaceholder('Ex. Maghreb Pièces SARL').fill(supplierName);
    await page.getByPlaceholder('Nom du contact commercial').fill('Contact Continu');
    await page.getByPlaceholder('0522123456').fill('0600000099');
    await page.getByRole('button', { name: /Créer le fournisseur/i }).click();
    await expect(page.getByText(supplierName).first()).toBeVisible({ timeout: 15000 });

    // Ouvrir fiche
    let dialog = await openSupplier(page, supplierName);

    // 2) Créer BC multi-lignes produits catalogue (UI)
    await dialog.getByRole('button', { name: 'Bons de commande', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau bon de commande/i }).click();
    await dialog.getByPlaceholder('Réf. BC (auto si vide)').fill(poRef);

    const row0 = dialog.locator('table tbody tr').nth(0);
    await row0.getByPlaceholder('Rechercher réf / désignation / marque / code-barres').fill(`SKU-${RUN}-A`);
    await row0.getByRole('button', { name: new RegExp(`T_${RUN}_A`) }).first().click();
    await row0.getByPlaceholder('Désignation ligne').fill(`T_${RUN}_LIGNE_A`);
    const row0Inputs = row0.locator('input.champ');
    await row0Inputs.nth(2).fill('10');
    await row0Inputs.nth(3).fill('50');

    await dialog.getByRole('button', { name: '+ Ligne' }).click();
    const row1 = dialog.locator('table tbody tr').nth(1);
    await row1.getByPlaceholder('Rechercher réf / désignation / marque / code-barres').fill(`SKU-${RUN}-B`);
    await row1.getByRole('button', { name: new RegExp(`T_${RUN}_B`) }).first().click();
    await row1.getByPlaceholder('Désignation ligne').fill(`T_${RUN}_LIGNE_B`);
    const row1Inputs = row1.locator('input.champ');
    await row1Inputs.nth(2).fill('6');
    await row1Inputs.nth(3).fill('30');

    await dialog.getByRole('button', { name: /Créer le bon de commande/i }).click();
    await expect(dialog.getByText(poRef).first()).toBeVisible({ timeout: 15000 });

    // 3) Vérifier product_id persistés
    const { data: poRow } = await sb.from('purchase_orders').select('id').eq('reference', poRef).single();
    poId = (poRow as any).id;
    const { data: items } = await sb.from('purchase_order_items').select('id,label,product_id,quantity').eq('purchase_order_id', poId).order('id');
    const itA = (items as any[]).find((i: any) => i.label.includes('LIGNE_A'));
    const itB = (items as any[]).find((i: any) => i.label.includes('LIGNE_B'));
    expect(itA.product_id).toBe(productA);
    expect(itB.product_id).toBe(productB);

    // 4) Créer BL lié au BC (UI)
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Bons de livraison', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau BL/i }).click();
    await dialog.getByPlaceholder('Réf. BL fournisseur').fill(bl1Ref);
    const bcSel = dialog.locator('select').filter({ hasText: 'Associer à un BC' }).first();
    await expect(bcSel.locator('option', { hasText: poRef }).first()).toHaveCount(1, { timeout: 15000 });
    const bcOptVal = await bcSel.locator('option', { hasText: poRef }).first().getAttribute('value');
    if (bcOptVal) await bcSel.selectOption(bcOptVal);
    await dialog.getByRole('button', { name: /Enregistrer le BL/i }).click();
    await expect(dialog.getByText(bl1Ref).first()).toBeVisible({ timeout: 15000 });

    // 5) Rapprochement (UI)
    await dialog.getByRole('button', { name: 'Bons de commande', exact: true }).click();
    await dialog.getByRole('button', { name: /Voir\/Impr\./i }).first().click();
    await expect(dialog.getByText(/Rapprochement BC/i).first()).toBeVisible({ timeout: 10000 });
    await expect(dialog.getByText(`T_${RUN}_LIGNE_A`).first()).toBeVisible();
    await expect(dialog.getByText(/Lié:|T_.*_A/).first()).toBeVisible();

    // Marquer commandée pour réception
    const markBtn = dialog.getByRole('button', { name: /Marquer commandée/i });
    if (await markBtn.count()) { await markBtn.click(); await page.waitForTimeout(1000); }

    // 6) Réception partielle (réelle RPC v2, même mécanisme UI) + contrôle sur-quantité
    const { data: bl1 } = await sb.from('supplier_delivery_notes').select('id').eq('supplier_reference', bl1Ref).single();
    const bl1Id = (bl1 as any).id;
    const over = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1Id, p_notes: `over ${RUN}`, p_lines: [{ purchase_order_item_id: itA.id, accepted: 999, refused: 0, damaged: 0 }] });
    expect(over.error).toBeTruthy();
    const rec1 = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1Id, p_notes: `rec1 ${RUN}`, p_lines: [
      { purchase_order_item_id: itA.id, accepted: 4, refused: 1, damaged: 0, comment: 'partiel' },
      { purchase_order_item_id: itB.id, accepted: 6, refused: 0, damaged: 0, comment: 'ok' },
    ]});
    expect(rec1.error).toBeFalsy();
    expect((Array.isArray(rec1.data)?rec1.data[0]:rec1.data)?.ok).toBe(true);

    // 7) Vérifier stock (DB = vérité persistée)
    const sA1 = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data as any).stock);
    const sB1 = Number(((await sb.from('products').select('stock').eq('id', productB).single()).data as any).stock);
    expect(sA1).toBe(stockA0 + 4);
    expect(sB1).toBe(stockB0 + 6);

    // 8) Deuxième BL + reliquat (UI BL + RPC réception réelle) + doublon BL bloqué
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Bons de livraison', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau BL/i }).click();
    await dialog.getByPlaceholder('Réf. BL fournisseur').fill(bl2Ref);
    const bcSel2 = dialog.locator('select').filter({ hasText: 'Associer à un BC' }).first();
    await expect(bcSel2.locator('option', { hasText: poRef }).first()).toHaveCount(1, { timeout: 15000 });
    const bcOptVal2 = await bcSel2.locator('option', { hasText: poRef }).first().getAttribute('value');
    if (bcOptVal2) await bcSel2.selectOption(bcOptVal2);
    await dialog.getByRole('button', { name: /Enregistrer le BL/i }).click();
    await expect(dialog.getByText(bl2Ref).first()).toBeVisible({ timeout: 15000 });

    const { data: bl2 } = await sb.from('supplier_delivery_notes').select('id').eq('supplier_reference', bl2Ref).single();
    const bl2Id = (bl2 as any).id;
    const dup = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl1Id, p_notes: `dup ${RUN}`, p_lines: [] });
    expect(dup.error).toBeTruthy();
    const rec2 = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: bl2Id, p_notes: `rec2 ${RUN}`, p_lines: [
      { purchase_order_item_id: itA.id, accepted: 5, refused: 0, damaged: 0, comment: 'reliquat' },
    ]});
    expect(rec2.error).toBeFalsy();
    expect((Array.isArray(rec2.data)?rec2.data[0]:rec2.data)?.ok).toBe(true);

    const sA2 = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data as any).stock);
    const sB2 = Number(((await sb.from('products').select('stock').eq('id', productB).single()).data as any).stock);
    expect(sA2).toBe(stockA0 + 9);
    expect(sB2).toBe(stockB0 + 6);

    // 9) Facture UI
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Factures', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouvelle facture/i }).click();
    await dialog.getByPlaceholder('N° facture fournisseur *').fill(invRef);
    await dialog.getByPlaceholder('Total TTC').fill('680');
    await dialog.getByRole('button', { name: /Enregistrer la facture/i }).click();
    await expect(dialog.getByText(invRef).first()).toBeVisible({ timeout: 15000 });

    // 10) Retour partiel (UI)
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau retour/i }).click();
    await dialog.getByPlaceholder('Réf. retour (auto si vide)').fill(retRef);
    await dialog.getByPlaceholder('Motif (produit incorrect/endommagé, qty, réf BL/réception/facture)').fill(`Retour ${RUN} BL ${bl1Ref}`);
    await dialog.locator('input[placeholder="Montant"]').first().fill('100');
    await dialog.getByRole('button', { name: /Enregistrer le retour/i }).click();
    await expect(dialog.getByText(retRef).first()).toBeVisible({ timeout: 15000 });

    // lier item retour au produit réel (donnée test) puis valider UI
    const { data: retRow } = await sb.from('supplier_returns').select('id').eq('reference', retRef).single();
    await (sb.from('supplier_return_items') as any).insert({ return_id: (retRow as any).id, establishment_id: establishmentId, product_id: productA, label: `T_${RUN}_RET_A`, quantity: 2, unit_price: 50 });

    // 11) Valider retour + sortie stock
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const beforeRet = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data as any).stock);
    const retLine = dialog.locator('tr', { hasText: retRef }).first();
    await expect(retLine).toBeVisible({ timeout: 10000 });
    await retLine.getByRole('button', { name: /Valider retour/i }).click();
    await expect(page.getByText(/validé/i).first()).toBeVisible({ timeout: 15000 });
    const afterRet = Number(((await sb.from('products').select('stock').eq('id', productA).single()).data as any).stock);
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
    expect(Number((avDb as any).amount_used)).toBe(50);
    expect(Number((avDb as any).amount_ttc) - Number((avDb as any).amount_used)).toBe(70);

    // 13) Solde/historique
    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await expect(dialog.locator('tr', { hasText: avRef }).first()).toContainText('70');
    await dialog.getByRole('button', { name: 'Historique', exact: true }).click();
    await expect(dialog.getByText(/Vue unifiée/i)).toBeVisible();
    await expect(dialog.getByText(poRef).first()).toBeVisible();

    // 14) Documents UI (PDF + photo, aperçu)
    // seed 1 PDF + 1 photo (données test)
    const pdfPath = `${establishmentId}/test-e2e/${RUN}.pdf`;
    const imgPath = `${establishmentId}/test-e2e/${RUN}.jpg`;
    const pdf = Buffer.from('%PDF-1.4 test document');
    const jpg = Buffer.from([0xff,0xd8,0xff,0xd9]);
    const up1 = await sb.storage.from('supplier-docs').upload(pdfPath, pdf, { contentType:'application/pdf', upsert:true });
    const up2 = await sb.storage.from('supplier-docs').upload(imgPath, jpg, { contentType:'image/jpeg', upsert:true });
    expect(up1.error).toBeFalsy();
    expect(up2.error).toBeFalsy();
    await (sb.from('supplier_documents') as any).insert([
      { establishment_id: establishmentId, supplier_id: (await sb.from('suppliers').select('id').eq('name', supplierName).single()).data.id, document_type:'facture', related_id: (await sb.from('supplier_invoices').select('id').eq('number', invRef).single()).data.id, file_name:`${RUN}.pdf`, storage_bucket:'supplier-docs', storage_path:pdfPath, mime_type:'application/pdf', size_bytes: pdf.length },
      { establishment_id: establishmentId, supplier_id: (await sb.from('suppliers').select('id').eq('name', supplierName).single()).data.id, document_type:'bon_livraison', related_id: bl1Id, file_name:`${RUN}.jpg`, storage_bucket:'supplier-docs', storage_path:imgPath, mime_type:'image/jpeg', size_bytes: jpg.length },
    ]);

    dialog = await openSupplier(page, supplierName);
    await dialog.getByRole('button', { name: 'Documents', exact: true }).click();
    await expect(dialog.getByText(`${RUN}.pdf`).first()).toBeVisible({ timeout: 10000 });
    await expect(dialog.getByText(`${RUN}.jpg`).first()).toBeVisible({ timeout: 10000 });
    // aperçu PDF
    const pdfRow = dialog.locator('tr', { hasText: `${RUN}.pdf` }).first();
    await pdfRow.getByRole('button', { name: 'Aperçu' }).click();
    await expect(page.getByText(/Aperçu document/i).first()).toBeVisible({ timeout: 10000 });
    await page.locator('[aria-label="Aperçu document"]').getByRole('button', { name: 'Fermer', exact: true }).click();
    // aperçu image
    const imgRow = dialog.locator('tr', { hasText: `${RUN}.jpg` }).first();
    await imgRow.getByRole('button', { name: 'Aperçu' }).click();
    await expect(page.getByRole('img', { name: `${RUN}.jpg` }).first()).toBeVisible({ timeout: 10000 });
  });
});

import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const EMAIL = process.env.E2E_MANAGER_EMAIL || '';
const PASSWORD = process.env.E2E_MANAGER_PASSWORD || '';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const RUN_ID = `T${Date.now().toString().slice(-7)}`;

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

test.describe.serial('Achats STAGING tail (9-13 + docs UI)', () => {
  test.skip(!hasCreds(), 'Creds/env manquants.');
  let sb:any; let establishmentId=''; let supplierId=''; let productId=''; let stock0=0;
  const invRef=`FAC-${RUN_ID}`; const retRef=`RET-${RUN_ID}`; const avRef=`AV-${RUN_ID}`;

  test.beforeAll(async () => {
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    if (!auth?.user) throw new Error('auth fail');
    const { data: prof } = await sb.from('profiles').select('establishment_id').eq('id', auth.user.id).single();
    establishmentId = (prof as any).establishment_id;
    const p = await (sb.from('products') as any).insert({ establishment_id: establishmentId, name: `T_${RUN_ID}_P`, category: 'piece', sku: `S-${RUN_ID}`, stock: 15 }).select('id,stock').single();
    if (p.error) throw new Error('seed product: '+p.error.message);
    productId = p.data.id; stock0 = Number(p.data.stock);
    const s = await (sb.from('suppliers') as any).insert({ establishment_id: establishmentId, name: `T_${RUN_ID}_F`, contact_name: 'E2E', phone: '0600000002' }).select('id').single();
    if (s.error) throw new Error('seed supplier: '+s.error.message);
    supplierId = s.data.id;
    // seed a PO + BL + reception (real RPC) so facture/retour/avoir have context
    const { data: po, error: poErr } = await (sb.from('purchase_orders') as any).insert({ establishment_id: establishmentId, supplier_id: supplierId, reference:`BC-${RUN_ID}`, status:'sent', ordered_at:new Date().toISOString().slice(0,10), total_amount:500, paid_amount:0 }).select('id').single();
    if (poErr) throw new Error('seed po: '+poErr.message);
    const poId = (po as any).id;
    const { data: poi, error: poiErr } = await (sb.from('purchase_order_items') as any).insert({ establishment_id: establishmentId, purchase_order_id: poId, product_id: productId, label:`T_${RUN_ID}_L`, quantity:5, received_quantity:0, unit_price:100 }).select('id').single();
    if (poiErr) throw new Error('seed poi: '+poiErr.message);
    const { data: bl, error: blErr } = await (sb.from('supplier_delivery_notes') as any).insert({ establishment_id: establishmentId, supplier_id: supplierId, purchase_order_id: poId, internal_reference:`BL-${RUN_ID}`, supplier_reference:`BLR-${RUN_ID}`, status:'enregistre' }).select('id').single();
    if (blErr) throw new Error('seed bl: '+blErr.message);
    const rec = await sb.rpc('receive_purchase_order_v2', { p_purchase_order_id: poId, p_delivery_note_id: (bl as any).id, p_notes:`seed ${RUN_ID}`, p_lines:[{ purchase_order_item_id: (poi as any).id, accepted:5, refused:0, damaged:0, comment:'ok' }]});
    if ((Array.isArray(rec.data)?rec.data[0]:rec.data)?.ok !== true) throw new Error('seed reception failed: '+rec.error?.message);
    // add a real PDF doc metadata+storage for UI test
    const path = `${establishmentId}/test-e2e/${RUN_ID}.pdf`;
    const pdf = Buffer.from('%PDF-1.4 test document');
    const up = await sb.storage.from('supplier-docs').upload(path, pdf, { contentType:'application/pdf', upsert:true });
    if (up.error) throw new Error('seed upload: '+up.error.message);
    await (sb.from('supplier_documents') as any).insert({ establishment_id: establishmentId, supplier_id: supplierId, document_type:'bon_livraison', related_id: (bl as any).id, file_name:`${RUN_ID}.pdf`, storage_bucket:'supplier-docs', storage_path:path, mime_type:'application/pdf', size_bytes: pdf.length, uploaded_by: (await sb.auth.getUser()).data.user?.id });
  });

  test.afterAll(async () => {
    try {
      if (!sb) return;
      const { data: docs } = await sb.from('supplier_documents').select('id,storage_path').eq('supplier_id', supplierId);
      for (const d of (docs||[]) as any[]) await sb.storage.from('supplier-docs').remove([d.storage_path]);
      await sb.from('supplier_documents').delete().eq('supplier_id', supplierId);
      const { data: crs } = await sb.from('supplier_credit_notes').select('id').eq('supplier_id', supplierId);
      for (const c of (crs||[]) as any[]) await sb.from('supplier_credit_note_usages').delete().eq('credit_note_id', c.id);
      await sb.from('supplier_credit_notes').delete().eq('supplier_id', supplierId);
      const { data: rets } = await sb.from('supplier_returns').select('id').eq('supplier_id', supplierId);
      for (const r of (rets||[]) as any[]) await sb.from('supplier_return_items').delete().eq('return_id', r.id);
      await sb.from('supplier_returns').delete().eq('supplier_id', supplierId);
      await sb.from('supplier_invoices').delete().eq('supplier_id', supplierId);
      const { data: pos } = await sb.from('purchase_orders').select('id').eq('supplier_id', supplierId);
      for (const po of (pos||[]) as any[]) {
        const { data: recs } = await sb.from('supplier_receptions').select('id').eq('purchase_order_id', po.id);
        for (const rec of (recs||[]) as any[]) await sb.from('supplier_reception_items').delete().eq('reception_id', rec.id);
        await sb.from('supplier_receptions').delete().eq('purchase_order_id', po.id);
        const { data: bls } = await sb.from('supplier_delivery_notes').select('id').eq('purchase_order_id', po.id);
        for (const bl of (bls||[]) as any[]) await sb.from('supplier_delivery_note_items').delete().eq('delivery_note_id', bl.id);
        await sb.from('supplier_delivery_notes').delete().eq('purchase_order_id', po.id);
        await sb.from('purchase_order_items').delete().eq('purchase_order_id', po.id);
      }
      await sb.from('stock_movements').delete().eq('product_id', productId);
      await sb.from('purchase_orders').delete().eq('supplier_id', supplierId);
      await sb.from('suppliers').delete().eq('id', supplierId);
      await sb.from('products').delete().eq('id', productId);
    } finally { await sb?.auth.signOut(); }
  });

  test('facture + retour + avoir + historique + documents UI', async ({ page }) => {
    test.setTimeout(180000);
    page.on('dialog', async (d) => {
      if (d.type() === 'prompt') await d.accept('50'); else await d.accept();
    });
    await login(page);
    let dialog = await openSupplier(page, `T_${RUN_ID}_F`);

    // 9 facture UI
    await dialog.getByRole('button', { name: 'Factures', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouvelle facture/i }).click();
    await dialog.getByPlaceholder('N° facture fournisseur *').fill(invRef);
    await dialog.getByPlaceholder('Total TTC').fill('500');
    await dialog.getByRole('button', { name: /Enregistrer la facture/i }).click();
    await expect(dialog.getByText(invRef).first()).toBeVisible({ timeout: 15000 });

    // 10-11 retour + validation
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouveau retour/i }).click();
    await dialog.getByPlaceholder('Réf. retour (auto si vide)').fill(retRef);
    await dialog.getByPlaceholder('Motif (produit incorrect/endommagé, qty, réf BL/réception/facture)').fill(`Retour ${RUN_ID}`);
    // montant field is "Montant"
    await dialog.locator('input[placeholder="Montant"]').first().fill('100');
    await dialog.getByRole('button', { name: /Enregistrer le retour/i }).click();
    await expect(dialog.getByText(retRef).first()).toBeVisible({ timeout: 15000 });
    // add return item (test data) then validate in UI
    const { data: retRow } = await sb.from('supplier_returns').select('id').eq('reference', retRef).eq('supplier_id', supplierId).single();
    await (sb.from('supplier_return_items') as any).insert({ return_id: retRow.id, establishment_id: establishmentId, product_id: productId, label: `T_${RUN_ID}_R`, quantity: 1, unit_price: 100 });
    dialog = await openSupplier(page, `T_${RUN_ID}_F`);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const before = Number(((await sb.from('products').select('stock').eq('id', productId).single()).data as any).stock);
    const retLine = dialog.locator('tr', { hasText: retRef }).first();
    await retLine.getByRole('button', { name: /Valider retour/i }).click();
    await expect(page.getByText(/validé/i).first()).toBeVisible({ timeout: 15000 });
    const after = Number(((await sb.from('products').select('stock').eq('id', productId).single()).data as any).stock);
    expect(after).toBe(before - 1);

    // 12 avoir + utilisation partielle
    dialog = await openSupplier(page, `T_${RUN_ID}_F`);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await dialog.getByRole('button', { name: /Nouvel avoir/i }).click();
    await dialog.getByPlaceholder('N° avoir fournisseur *').fill(avRef);
    await dialog.getByPlaceholder('Montant TTC (auto HT+TVA si vide)').fill('120');
    await dialog.locator('select').filter({ hasText: 'En attente' }).first().selectOption('valide');
    await dialog.getByRole('button', { name: /Enregistrer l'avoir/i }).click();
    await expect(dialog.getByText(avRef).first()).toBeVisible({ timeout: 15000 });
    dialog = await openSupplier(page, `T_${RUN_ID}_F`);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    const avLine = dialog.locator('tr', { hasText: avRef }).first();
    await avLine.getByRole('button', { name: /Utiliser \/ Rembourser/i }).click();
    await expect(page.getByText(/Solde restant|Utilisation enregistrée|Remboursement enregistré/i).first()).toBeVisible({ timeout: 15000 });

    // 13 historique + solde
    dialog = await openSupplier(page, `T_${RUN_ID}_F`);
    await dialog.getByRole('button', { name: 'Retours & avoirs', exact: true }).click();
    await expect(dialog.locator('tr', { hasText: avRef }).first()).toContainText('70');
    await dialog.getByRole('button', { name: 'Historique', exact: true }).click();
    await expect(dialog.getByText(/Vue unifiée/i)).toBeVisible();

    // Documents UI
    await dialog.getByRole('button', { name: 'Documents', exact: true }).click();
    await expect(dialog.getByText(/Documents fournisseur/i).first()).toBeVisible();
    await expect(dialog.getByText(`${RUN_ID}.pdf`).first()).toBeVisible({ timeout: 10000 });
    await dialog.getByRole('button', { name: 'Aperçu' }).first().click();
    await expect(page.getByText(/Aperçu document/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: 'Fermer' }).first()).toBeVisible();
  });
});

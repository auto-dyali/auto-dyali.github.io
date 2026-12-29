import type { Page, Route } from '@playwright/test';

/**
 * AUTO DYALI — ACHATS PRO P1 — FIXTURES E2E (100 % locales, 100 % fictives).
 *
 * Mini-monde cohérent pour valider dans un VRAI navigateur (Playwright) les
 * écrans modifiés en P1 : liste fournisseurs (recherche/tri/pagination côté
 * serveur), fiche (8 onglets), BC, BL/réceptions, factures (+ paiements dans
 * le détail), retours/avoirs, historique (rapprochement P1-A), documents,
 * dashboard, demandes Manager + Employé.
 *
 * Aucune donnée réelle : identifiants `sup-1`, `fac-1`, … ; montants fictifs.
 * Les mocks ignorent les filtres PostgREST (eq/in/limit) : toutes les lignes
 * fixture sont renvoyées pour chaque table — suffisant pour la validation
 * responsive/overflow et le rendu des écrans.
 */

export const EST = 'est-1'; // establishment_id du profil manager mocké

export const FEATURE_KEYS = [
  'dashboard', 'clients', 'vehicles', 'catalogue', 'stock', 'pos',
  'invoices', 'quotes', 'suppliers', 'reports_basic', 'stock_advanced',
  'purchasing', 'employees', 'advanced_suppliers', 'advanced_permissions', 'support',
];

/** Forfait effectif mocké (RPC my_plan) — affichage « réel » lu serveur. */
export const PLAN_MOCK = 'silver';

/**
 * Matrice plan_features mockée (enabled=true uniquement) : sert au calcul du
 * « forfait requis » (planRequisPour) dans ModuleVerrouille. Heréditaire :
 * standard ⊂ silver ⊂ gold.
 */
export const PLAN_FEATURES_MOCK = [
  ...['dashboard', 'clients', 'vehicles', 'catalogue', 'stock', 'pos', 'invoices', 'quotes', 'suppliers', 'reports_basic', 'support']
    .map((feature_key) => ({ plan_code: 'standard', feature_key, enabled: true })),
  ...['stock_advanced', 'purchasing', 'employees', 'workshop', 'appointments', 'tires', 'barcode', 'excel', 'reports_finance', 'cheques', 'alerts', 'crm']
    .map((feature_key) => ({ plan_code: 'silver', feature_key, enabled: true })),
  ...['ai', 'automation', 'analytics', 'multisite', 'whatsapp', 'custom_reports', 'advanced_permissions', 'advanced_suppliers']
    .map((feature_key) => ({ plan_code: 'gold', feature_key, enabled: true })),
];

const PROFILES = [
  { id: 'prof-1', full_name: 'Youssef Bennani', role: 'manager' },
  { id: 'prof-2', full_name: 'Amina El Idrissi', role: 'employee' },
];

const SUPPLIERS = [
  {
    id: 'sup-1',
    name: 'Garage Atlas Pièces',
    contact_name: 'Karim Benali',
    phone: '0661234567',
    email: 'contact@atlas-pieces.test',
    notes: JSON.stringify({ meta: { categorie: 'Pièces détachées', ville: 'Casablanca', ice: '001234567890' } }),
    balance_due: 1260.8,
  },
  {
    id: 'sup-2',
    name: 'Lubrifiants Nord SARL',
    contact_name: null,
    phone: '0677654321',
    email: null,
    notes: null,
    balance_due: 0,
  },
];

const PRODUCTS = [
  { id: 'prod-1', name: 'Filtre à huile premium', sku: 'FIL-001', brand: 'Atlas', barcode: '6111222333445', category: 'Filtration', manufacturer_ref: 'ATL-FIL-1', purchase_price: 120, tax_rate: 20, stock: 42, unit: 'pièce' },
  { id: 'prod-2', name: 'Plaquettes frein avant', sku: 'PLA-010', brand: 'StopMax', barcode: '6119988776654', category: 'Freinage', manufacturer_ref: 'SM-PLA-10', purchase_price: 300, tax_rate: 20, stock: 12, unit: 'jeu' },
];

const PURCHASE_ORDERS = [
  { id: 'bc-1', reference: 'BC-2026-001', status: 'partially_received', ordered_at: '2026-12-01', expected_at: '2026-12-10', received_at: '2026-12-12', total_amount: 2260.8, paid_amount: 1000, order_kind: 'standard', supplier_id: 'sup-1' },
  { id: 'bc-2', reference: 'BC-2026-002', status: 'sent', ordered_at: '2026-12-15', expected_at: '2026-12-20', received_at: null, total_amount: 800, paid_amount: 0, order_kind: 'standard', supplier_id: 'sup-1' }, // BC sans réception (rapprochement)
];

const PURCHASE_ORDER_ITEMS = [
  { id: 'poi-1', purchase_order_id: 'bc-1', label: 'Filtre à huile premium', quantity: 10, received_quantity: 6, unit_price: 120, product_id: 'prod-1', discount_pct: 5, tva_pct: 20 },
  { id: 'poi-2', purchase_order_id: 'bc-1', label: 'Plaquettes frein avant', quantity: 4, received_quantity: 4, unit_price: 300, product_id: 'prod-2', discount_pct: 0, tva_pct: 20 },
  { id: 'poi-3', purchase_order_id: 'bc-2', label: "Vidange 5W30 (bidon 20L)", quantity: 8, received_quantity: 0, unit_price: 100, product_id: null, discount_pct: 0, tva_pct: 20 },
];

const DELIVERY_NOTES = [
  { id: 'bl-1', internal_reference: 'BL-2026-001', supplier_reference: 'ATL-BL-77', document_date: '2026-12-12', status: 'recu', purchase_order_id: 'bc-1', supplier_id: 'sup-1', created_at: '2026-12-12T09:00:00Z' },
];

const DELIVERY_NOTE_ITEMS = [
  { id: 'bli-1', delivery_note_id: 'bl-1', product_id: 'prod-1', label: 'Filtre à huile premium', quantity_delivered: 6, quantity_accepted: 6, quantity_rejected: 0, discrepancy_status: 'conforme', tva_pct: 20, unit_price: 120 },
  { id: 'bli-2', delivery_note_id: 'bl-1', product_id: 'prod-2', label: 'Plaquettes frein avant', quantity_delivered: 4, quantity_accepted: 4, quantity_rejected: 0, discrepancy_status: 'conforme', tva_pct: 20, unit_price: 300 },
];

const RECEPTIONS = [
  { id: 'rec-1', received_at: '2026-12-12T10:00:00Z', status: 'validee', delivery_note_id: 'bl-1', purchase_order_id: 'bc-1', received_by: 'prof-1', annulation_de_reception_id: null, motif_annulation: null, supplier_id: 'sup-1', establishment_id: EST },
];

const RECEPTION_ITEMS = [
  { reception_id: 'rec-1', purchase_order_item_id: 'poi-1', product_id: 'prod-1', quantity_received: 6, quantity_refused: 0, quantity_damaged: 0, anomaly_comment: null },
  { reception_id: 'rec-1', purchase_order_item_id: 'poi-2', product_id: 'prod-2', quantity_received: 4, quantity_refused: 0, quantity_damaged: 0, anomaly_comment: null },
];

const INVOICES = [
  { id: 'fac-1', number: 'FAC-2026-001', invoice_date: '2026-12-13', due_date: '2026-01-12', total: 2260.8, paid_amount: 1000, status: 'partiellement_payee', purchase_order_id: 'bc-1', supplier_id: 'sup-1' },
  { id: 'fac-2', number: 'FAC-2026-002', invoice_date: '2026-12-14', due_date: '2026-01-13', total: 800, paid_amount: 800, status: 'payee', purchase_order_id: null, supplier_id: 'sup-1' },
  { id: 'fac-3', number: 'FAC-2026-003', invoice_date: '2026-12-18', due_date: '2026-01-17', total: 500, paid_amount: 0, status: 'a_payer', purchase_order_id: null, supplier_id: 'sup-1' }, // sans paiement → annulable
  { id: 'fac-4', number: 'FAC-2026-004', invoice_date: '2026-11-20', due_date: '2026-12-20', total: 300, paid_amount: 0, status: 'annulee', purchase_order_id: null, supplier_id: 'sup-1' },
];

const INVOICE_ITEMS = [
  { invoice_id: 'fac-1', product_id: 'prod-1', label: 'Filtre à huile premium', quantity: 6, unit_price: 120, discount_pct: 5, tva_amount: 136.8, ttc_amount: 820.8 },
  { invoice_id: 'fac-1', product_id: 'prod-2', label: 'Plaquettes frein avant', quantity: 4, unit_price: 300, discount_pct: 0, tva_amount: 240, ttc_amount: 1440 },
  { invoice_id: 'fac-3', product_id: null, label: 'Prestation montage', quantity: 1, unit_price: 500, discount_pct: 0, tva_amount: 100, ttc_amount: 600 },
];

const PAYMENTS = [
  { id: 'pay-1', invoice_id: 'fac-1', payment_date: '2026-12-15', amount: 1000, mode: 'virement', reference: 'VIR-2026-001', notes: null, contre_ecrit_de: null, motif: null, created_by: 'prof-1', created_at: '2026-12-15T10:00:00Z', supplier_id: 'sup-1' },
  { id: 'pay-2', invoice_id: 'fac-2', payment_date: '2026-12-16', amount: 800, mode: 'espece', reference: 'ESP-2026-002', notes: null, contre_ecrit_de: null, motif: null, created_by: 'prof-1', created_at: '2026-12-16T10:00:00Z', supplier_id: 'sup-1' },
];

const RETURNS = [
  { id: 'ret-1', reference: 'RET-2026-001', reason: 'Produit non conforme (lot 2)', total_amount: 120, status: 'valide', created_at: '2026-12-17T09:00:00Z', purchase_order_id: 'bc-1', linked_bl_id: 'bl-1', linked_reception_id: 'rec-1', supplier_id: 'sup-1', establishment_id: EST },
];

const RETURN_ITEMS = [
  { return_id: 'ret-1', product_id: 'prod-1', quantity: 1, unit_price: 120, discount_pct: 0, tva_pct: 20 },
];

const CREDIT_NOTES = [
  { id: 'av-1', number: 'AVO-2026-001', credit_date: '2026-12-18', amount_ht: 100, vat_amount: 20, amount_ttc: 120, amount_used: 60, amount_refunded: 0, status: 'valide', supplier_return_id: 'ret-1', supplier_invoice_id: 'fac-1', supplier_id: 'sup-1' },
];

const CREDIT_NOTE_USAGES = [
  { id: 'usage-1', credit_note_id: 'av-1', supplier_invoice_id: 'fac-1', amount: 60, usage_type: 'utilisation', motif: 'Solde partiel facture FAC-2026-001', created_at: '2026-12-18T11:00:00Z' },
];

const DOCUMENTS = [
  { id: 'doc-1', document_type: 'facture', related_id: 'fac-1', file_name: 'facture-2026-001.pdf', storage_bucket: 'fournisseurs-docs', storage_path: 'sup-1/facture-2026-001.pdf', mime_type: 'application/pdf', size_bytes: 204800, created_at: '2026-12-13T10:00:00Z', uploaded_by: 'prof-1', archive_le: null, archive_par: null, archive_motif: null, supplier_id: 'sup-1' },
];

/** Table → lignes fixture (toutes les colonnes demandées par le module). */
export const TABLE_FIXTURES: Record<string, unknown[]> = {
  suppliers: SUPPLIERS,
  products: PRODUCTS,
  profiles: PROFILES,
  purchase_orders: PURCHASE_ORDERS,
  purchase_order_items: PURCHASE_ORDER_ITEMS,
  supplier_delivery_notes: DELIVERY_NOTES,
  supplier_delivery_note_items: DELIVERY_NOTE_ITEMS,
  supplier_receptions: RECEPTIONS,
  supplier_reception_items: RECEPTION_ITEMS,
  supplier_invoices: INVOICES,
  supplier_invoice_items: INVOICE_ITEMS,
  supplier_payments: PAYMENTS,
  supplier_returns: RETURNS,
  supplier_return_items: RETURN_ITEMS,
  supplier_credit_notes: CREDIT_NOTES,
  supplier_credit_note_usages: CREDIT_NOTE_USAGES,
  supplier_documents: DOCUMENTS,
};

async function fulfill(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}

/**
 * Enregistre APRÈS installSupabaseMocks (les routes dernières enregistrées
 * ont la priorité) : une route par table fixture + my_features.
 */
export async function mockAchatsFixtures(page: Page) {
  await page.route('**/rest/v1/rpc/my_features', (route) =>
    fulfill(route, FEATURE_KEYS.map((f) => ({ feature_key: f, enabled: true }))));
  // Forfait effectif (my_plan) + matrice (plan_features) — migration 0102.
  await page.route('**/rest/v1/rpc/my_plan', (route) => fulfill(route, PLAN_MOCK));
  await page.route('**/rest/v1/plan_features*', (route) => fulfill(route, PLAN_FEATURES_MOCK));
  for (const [table, rows] of Object.entries(TABLE_FIXTURES)) {
    await page.route(`**/rest/v1/${table}*`, (route) => fulfill(route, rows));
  }
}

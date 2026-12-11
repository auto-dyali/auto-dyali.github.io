#!/usr/bin/env node
/**
 * AUTO_D — B-03 : mesure de la symétrie du cycle vente → retour sur le stock.
 *
 * Mesure, sur l'instance PostgreSQL locale, l'écart entre le compteur
 * physique `products.stock` et le grand livre (`stock_movements`) après un
 * cycle complet « vente d'une quantité fractionnaire puis retour ».
 *
 *   • avec `products.stock` = integer  → le cycle N'EST PAS réversible
 *     (mesuré : 10 → 8 → 11, écart +1) ;
 *   • avec `products.stock` = numeric  → le cycle est exact
 *     (mesuré : 10 → 7.5 → 10, écart 0).
 *
 * Le script utilise les VRAIES fonctions serveur : `create_pos_sale_v2`
 * (migration 0025, en production) et `refund_pos_sale` (migration B-02).
 *
 * Usage : node scripts/measure-b03-stock-symmetry.mjs
 */
import { creerClientLocal, creerFixtures, nettoyerFixtures, psqlAdmin } from "./pos-local-pg-client.mjs";

const typeStock = (() => {
  const r = psqlAdmin(
    `select format_type(a.atttypid, a.atttypmod)
       from pg_attribute a
      where a.attrelid = 'public.products'::regclass
        and a.attname = 'stock' and not a.attisdropped`,
  );
  return (r.stdout || "inconnu").trim();
})();

const fx = creerFixtures({ prefixe: `b03-${Date.now()}` });
const c = creerClientLocal({ userId: fx.managerId, email: "m@test.local", role: "manager" });

const qte = 2.5;

try {
  const p = await c.from("products").insert({
    establishment_id: fx.etabId, sku: `B03-${Date.now()}`, name: "Produit B03", category: "piece",
    unit: "unité", sale_price: 40, tax_rate: 20, min_stock: 0, is_active: true, stock: 10,
  }).select("*").single();
  console.log(`type products.stock                : ${typeStock}`);
  console.log(`stock initial                      : ${p.data.stock}`);

  // --- VENTE serveur (RPC de production) ---------------------------------------
  const ref = `B03-${Date.now()}`;
  const { data: venteId, error: eVente } = await c.rpc("create_pos_sale_v2", {
    p_reference: ref,
    p_client_id: null,
    p_vehicle_id: null,
    p_work_order_id: null,
    p_items: [{
      product_id: p.data.id, service_id: null, label: "Produit B03",
      quantity: qte, unit_price: 40, tax_rate: 20, discount: 0,
    }],
    p_payments: [{ method: "cash", amount: 100 }],
  });
  if (eVente) { console.log("ERREUR vente :", eVente.message); process.exit(1); }

  const apresVente = await c.from("products").select("stock").eq("id", p.data.id).single();
  const mvtVente = await c.from("stock_movements").select("*").eq("reference", ref).then((r) => r.data ?? []);
  console.log(`stock après VENTE (qte=${qte})      : ${apresVente.data.stock}`);
  console.log(`grand livre VENTE (mouvement)       : ${mvtVente[0]?.quantity}`);

  // --- RETOUR serveur (RPC B-02) ----------------------------------------------
  const { data: res, error: eRet } = await c.rpc("refund_pos_sale", {
    p_sale_id: venteId, p_motif: "mesure B-03",
  });
  if (eRet) { console.log("ERREUR retour :", eRet.message); process.exit(1); }

  const apresRetour = await c.from("products").select("stock").eq("id", p.data.id).single();
  const mvtRetour = await c.from("stock_movements").select("*").eq("reference", `RET-${ref}`).then((r) => r.data ?? []);
  console.log(`stock après RETOUR                 : ${apresRetour.data.stock}`);
  console.log(`grand livre RETOUR (mouvement)      : ${mvtRetour[0]?.quantity}`);
  console.log(`dérive signalée par la RPC          : ${res.derive_stock}`);
  console.log("");
  console.log(`→ stock de départ                   : 10`);
  console.log(`→ stock après vente + retour        : ${apresRetour.data.stock}`);
  console.log(`→ ÉCART (doit être 0)              : ${Number(apresRetour.data.stock) - 10}`);
  console.log("");
  console.log(Number(apresRetour.data.stock) - 10 === 0
    ? "✓ Cycle réversible : le compteur physique est exact."
    : "✗ Cycle NON réversible : le compteur integer ne peut pas porter la fraction.");
} finally {
  nettoyerFixtures(fx);
}

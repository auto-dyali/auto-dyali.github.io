/**
 * AUTO DYALI — Preuves PGlite : réinitialisation INDIVIDUELLE d'un compte Pro.
 *
 * RÈGLE PROUVÉE : un reset ne touche QUE l'établissement ciblé (isolation
 * absolue par establishment_id). Aucune réinitialisation globale.
 *
 * Scénarios (A=Garage Atlas, B=Garage Souss, C=Garage Agadir, D créé après) :
 *  1  reset ventes A              -> stock A inchangé
 *  2  reset stock B               -> ventes B inchangées
 *  3  reset documents C
 *  4  reset chèques+historiques A
 *  5  reset complet A             -> B et C strictement inchangés
 *  6  reset complet B             -> A et C non modifiés
 *  7  reset complet C
 *  8  nouvel établissement D (après installation) reset D -> A/B/C intacts
 *  9  relation croisée/incohérente -> refus
 * 10  identifiant falsifié/inexistant -> refus
 * 11  confirmation nom incorrecte -> refus
 * 12  échec SQL -> rollback complet
 * 13  double exécution (2e = no-op sûr, 0 résidu)
 * 14  conservation produits/comptes/permissions/abonnements
 * 15  registre fichiers Storage retiré uniquement pour la cible
 * 16  journal d'audit présent
 * 17  autorisations : manager/employé/anonyme refusés ; super admin OK
 * 18  compteurs serveur (aperçu) = périmètre réel
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8");
const MIG = read("supabase/migrations/20261231100000_reset_compte_pro.sql");

const SA  = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MGR = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EMP = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const A = "11111111-1111-4111-8111-111111111111"; // Garage Atlas
const B = "22222222-2222-4222-8222-222222222222"; // Garage Souss
const C = "33333333-3333-4333-8333-333333333333"; // Garage Agadir
const D = "44444444-4444-4444-8444-444444444444"; // créé après installation

const ok = (nom, cond, detail = "") => {
  const line = `${cond ? "OK" : "ECHEC"} ${nom}${detail ? " :: " + detail : ""}`;
  console.log(line);
  if (!cond) process.exitCode = 1;
};
const q = async (db, sql, params = []) => db.query(sql, params);
const scalar = async (db, sql, params = []) => (await q(db, sql, params)).rows[0];
const appelle = async (db, sql, params = []) => {
  try { return await q(db, sql, params); }
  catch (e) { return { erreur: String(e.message).split("\n")[0] }; }
};

async function base() {
  const db = new PGlite();
  await db.exec(`
    create schema if not exists extensions;
    create schema if not exists auth;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    create or replace function extensions.uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;
    create table if not exists auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create or replace function auth.role() returns text language sql stable as $$ select 'authenticated' $$;

    create table public.establishments (
      id uuid primary key default gen_random_uuid(),
      name text not null, slug text unique, plan text default 'standard', is_active boolean default true,
      created_at timestamptz default now()
    );
    create table public.profiles (
      id uuid primary key, full_name text, establishment_id uuid references public.establishments(id),
      role text not null default 'employee', is_active boolean default true
    );
    create table public.audit_log (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid, actor_id uuid, action text, entity text, entity_id uuid,
      payload_json jsonb, created_at timestamptz default now()
    );
    create table public.permissions (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid references public.establishments(id) on delete cascade,
      role text not null, module text not null, can_view boolean default true,
      can_create boolean default false, can_edit boolean default false, can_delete boolean default false
    );
    create table public.subscriptions (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid references public.establishments(id) on delete cascade,
      plan_code text, status text default 'active'
    );
    create table public.clients (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      full_name text, balance_due numeric default 0
    );
    create table public.suppliers (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      name text, balance_due numeric default 0
    );
    create table public.products (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      name text, sku text, barcode text, sale_price numeric default 0, stock numeric default 0
    );
    create table public.sales (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      reference text, status text default 'paid', total numeric default 0
    );
    create table public.sale_items (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      sale_id uuid not null references public.sales(id) on delete cascade,
      label text, quantity numeric default 1, unit_price numeric default 0
    );
    create table public.payments (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      sale_id uuid references public.sales(id) on delete cascade,
      amount numeric default 0, method text default 'cash'
    );
    create table public.invoices (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      sale_id uuid references public.sales(id) on delete restrict,
      number text, total numeric default 0
    );
    create table public.stock_movements (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      product_id uuid references public.products(id), quantity numeric default 0, direction text
    );
    create table public.inventory_counts (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      label text
    );
    create table public.product_lots (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      product_id uuid references public.products(id), lot_code text
    );
    create table public.quotes (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      reference text
    );
    create table public.quote_items (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      quote_id uuid not null references public.quotes(id) on delete cascade,
      label text
    );
    create table public.purchase_orders (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      reference text
    );
    create table public.purchase_order_items (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
      label text
    );
    create table public.supplier_invoices (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      number text, total numeric default 0
    );
    create table public.cheques (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      amount numeric, status text default 'en_attente', number text
    );
    create table public.cheque_events (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      cheque_id uuid not null references public.cheques(id) on delete cascade,
      event_type text
    );
    create table public.cheque_allocations (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      cheque_id uuid not null references public.cheques(id) on delete cascade,
      sale_id uuid references public.sales(id) on delete cascade,
      amount numeric
    );
    create table public.client_credit_settlements (
      idempotence_key text primary key,
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      client_id uuid not null references public.clients(id) on delete cascade,
      allocations jsonb not null default '[]', resultat jsonb not null default '{}'
    );
    create table public.establishment_storage_files (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      category text not null, bucket_id text not null, object_path text not null,
      file_name text not null, size_bytes integer default 0, deleted_at timestamptz
    );
    create table public.cash_sessions (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      opening_amount numeric default 0
    );
    create table public.expenses (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      label text, amount numeric default 0
    );
    create table public.interventions (
      id uuid primary key default gen_random_uuid(),
      establishment_id uuid not null references public.establishments(id) on delete cascade,
      sale_id uuid references public.sales(id) on delete restrict,
      status text default 'brouillon'
    );

    create or replace function public.is_saas_admin() returns boolean language sql stable as $$
      select exists(select 1 from public.profiles p where p.id = auth.uid() and p.role = 'saas_admin')
    $$;
  `);

  // Appliquer la migration (fonctions + archive) — schéma déjà en place.
  await db.exec(MIG);

  // Données de référence
  await q(db, `insert into auth.users(id,email) values ($1,'sa@example.invalid'),($2,'mgr@example.invalid'),($3,'emp@example.invalid')`, [SA,MGR,EMP]);
  await q(db, `insert into public.profiles(id,full_name,role,is_active) values ($1,'Super Admin','saas_admin',true)`, [SA]);

  for (const [id, nom, slug] of [[A,'Garage Atlas','atlas'],[B,'Garage Souss','souss'],[C,'Garage Agadir','agadir']]) {
    await q(db, `insert into public.establishments(id,name,slug,plan,is_active) values ($1,$2,$3,'standard',true)`, [id,nom,slug]);
    await q(db, `insert into public.subscriptions(establishment_id,plan_code,status) values ($1,'standard','active')`, [id]);
    await q(db, `insert into public.permissions(establishment_id,role,module,can_view) values ($1,'manager','dashboard',true)`, [id]);
    await q(db, `insert into public.clients(id,establishment_id,full_name,balance_due) values (gen_random_uuid(),$1,$2,150)`, [id, `Client ${nom}`]);
    await q(db, `insert into public.suppliers(id,establishment_id,name,balance_due) values (gen_random_uuid(),$1,$2,200)`, [id, `Fournisseur ${nom}`]);
    await q(db, `insert into public.products(id,establishment_id,name,sku,barcode,sale_price,stock) values (gen_random_uuid(),$1,$2,$3,$4,99,10)`, [id, `Produit ${nom}`, `SKU-${slug}`, `BC-${slug}`]);
  }
  // Comptes manager/employé rattachés à A (doivent être conservés)
  await q(db, `insert into public.profiles(id,full_name,establishment_id,role,is_active) values ($1,'Manager Atlas',$2,'manager',true)`, [MGR,A]);
  await q(db, `insert into public.profiles(id,full_name,establishment_id,role,is_active) values ($1,'Employe Atlas',$2,'employee',true)`, [EMP,A]);

  // Données opérationnelles pour A,B,C (isolées)
  for (const id of [A,B,C]) {
    const sale = (await q(db, `insert into public.sales(establishment_id,reference,total,status) values ($1,$2,500,'paid') returning id`, [id,`V-${id.slice(0,4)}`])).rows[0].id;
    await q(db, `insert into public.sale_items(establishment_id,sale_id,label,quantity,unit_price) values ($1,$2,'Ligne',2,250)`, [id,sale]);
    await q(db, `insert into public.payments(establishment_id,sale_id,amount,method) values ($1,$2,500,'cash')`, [id,sale]);
    await q(db, `insert into public.invoices(establishment_id,sale_id,number,total) values ($1,$2,$3,500)`, [id,sale,`FAC-${id.slice(0,4)}`]);
    const ch = (await q(db, `insert into public.cheques(establishment_id,amount,status,number) values ($1,1000,'en_attente',$2) returning id`, [id,`CH-${id.slice(0,4)}`])).rows[0].id;
    await q(db, `insert into public.cheque_events(establishment_id,cheque_id,event_type) values ($1,$2,'created')`, [id,ch]);
    await q(db, `insert into public.cheque_allocations(establishment_id,cheque_id,sale_id,amount) values ($1,$2,$3,500)`, [id,ch,sale]);
    const prod = (await q(db, `select id from public.products where establishment_id=$1 limit 1`, [id])).rows[0].id;
    await q(db, `insert into public.stock_movements(establishment_id,product_id,quantity,direction) values ($1,$2,5,'in')`, [id,prod]);
    await q(db, `insert into public.inventory_counts(establishment_id,label) values ($1,'Inventaire')`, [id]);
    await q(db, `insert into public.product_lots(establishment_id,product_id,lot_code) values ($1,$2,'LOT1')`, [id,prod]);
    const quote = (await q(db, `insert into public.quotes(establishment_id,reference) values ($1,$2) returning id`, [id,`DEV-${id.slice(0,4)}`])).rows[0].id;
    await q(db, `insert into public.quote_items(establishment_id,quote_id,label) values ($1,$2,'Ligne devis')`, [id,quote]);
    await q(db, `insert into public.supplier_invoices(establishment_id,number,total) values ($1,$2,300)`, [id,`FF-${id.slice(0,4)}`]);
    const cli = (await q(db, `select id from public.clients where establishment_id=$1 limit 1`, [id])).rows[0].id;
    await q(db, `insert into public.client_credit_settlements(idempotence_key,establishment_id,client_id,allocations,resultat) values ($1,$2,$3,'[]','{}')`, [`settle-${id.slice(0,4)}`,id,cli]);
    await q(db, `insert into public.establishment_storage_files(establishment_id,category,bucket_id,object_path,file_name,size_bytes) values ($1,'factures','etablissements',$2,'f.pdf',100)`, [id, `${id}/factures/f.pdf`]);
    await q(db, `insert into public.establishment_storage_files(establishment_id,category,bucket_id,object_path,file_name,size_bytes) values ($1,'cheques','etablissements',$2,'c.jpg',50)`, [id, `${id}/cheques/c.jpg`]);
    await q(db, `insert into public.cash_sessions(establishment_id,opening_amount) values ($1,100)`, [id]);
    await q(db, `insert into public.expenses(establishment_id,label,amount) values ($1,'Loyer',1000)`, [id]);
    await q(db, `insert into public.interventions(establishment_id,sale_id,status) values ($1,$2,'terminee')`, [id,sale]);
  }

  await q(db, `select set_config('request.jwt.claim.sub',$1,false)`, [SA]);
  return db;
}

async function snap(db, ids, label) {
  const out = { label };
  for (const [name,id] of ids) {
    out[name] = {
      sales: Number((await scalar(db,`select count(*)::int n from public.sales where establishment_id=$1`,[id])).n),
      sale_items: Number((await scalar(db,`select count(*)::int n from public.sale_items where establishment_id=$1`,[id])).n),
      payments: Number((await scalar(db,`select count(*)::int n from public.payments where establishment_id=$1`,[id])).n),
      stock_moves: Number((await scalar(db,`select count(*)::int n from public.stock_movements where establishment_id=$1`,[id])).n),
      product_stock: Number((await scalar(db,`select coalesce(sum(stock),0) s from public.products where establishment_id=$1`,[id])).s),
      documents_quotes: Number((await scalar(db,`select count(*)::int n from public.quotes where establishment_id=$1`,[id])).n),
      documents_invoices: Number((await scalar(db,`select count(*)::int n from public.invoices where establishment_id=$1`,[id])).n),
      documents_supplier_invoices: Number((await scalar(db,`select count(*)::int n from public.supplier_invoices where establishment_id=$1`,[id])).n),
      cheques: Number((await scalar(db,`select count(*)::int n from public.cheques where establishment_id=$1`,[id])).n),
      cheque_events: Number((await scalar(db,`select count(*)::int n from public.cheque_events where establishment_id=$1`,[id])).n),
      cheque_allocations: Number((await scalar(db,`select count(*)::int n from public.cheque_allocations where establishment_id=$1`,[id])).n),
      products: Number((await scalar(db,`select count(*)::int n from public.products where establishment_id=$1`,[id])).n),
      clients: Number((await scalar(db,`select count(*)::int n from public.clients where establishment_id=$1`,[id])).n),
      suppliers: Number((await scalar(db,`select count(*)::int n from public.suppliers where establishment_id=$1`,[id])).n),
      profiles: Number((await scalar(db,`select count(*)::int n from public.profiles where establishment_id=$1`,[id])).n),
      permissions: Number((await scalar(db,`select count(*)::int n from public.permissions where establishment_id=$1`,[id])).n),
      subscriptions: Number((await scalar(db,`select count(*)::int n from public.subscriptions where establishment_id=$1`,[id])).n),
      files_active: Number((await scalar(db,`select count(*)::int n from public.establishment_storage_files where establishment_id=$1 and deleted_at is null`,[id])).n),
      cash_sessions: Number((await scalar(db,`select count(*)::int n from public.cash_sessions where establishment_id=$1`,[id])).n),
      interventions: Number((await scalar(db,`select count(*)::int n from public.interventions where establishment_id=$1`,[id])).n),
    };
  }
  return out;
}
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

const db = await base();
const IDS = [["A",A],["B",B],["C",C]];
const before0 = await snap(db, IDS, "initial");
console.log("AVANT", JSON.stringify(before0));

// 18) aperçu serveur compteurs réels
const apercuA = (await q(db, `select public.admin_reset_establishment_preview($1,'ventes') as r`, [A])).rows[0].r;
ok("apercu_cible_A", apercuA.etablissement.id === A && apercuA.etablissement.name === 'Garage Atlas');
ok("apercu_compteurs_ventes_A", apercuA.compteurs.ventes === 1 && apercuA.compteurs.lignes_ventes === 1);
ok("apercu_mode_ventes_ne_touche_pas_cheques", apercuA.compteurs.cheques === 0); // le mode ventes n'inclut pas les chèques
const apercuAcheques = (await q(db, `select public.admin_reset_establishment_preview($1,'cheques') as r`, [A])).rows[0].r;
ok("apercu_mode_cheques_compte_1", apercuAcheques.compteurs.cheques === 1);
ok("apercu_meme_perimetre", Array.isArray(apercuA.conserves) && apercuA.conserves.length >= 5);

// 10) identifiant falsifié/inexistant
let r = await appelle(db, `select public.admin_reset_establishment($1,'complet','Garage Atlas',true) as r`, ["99999999-9999-4999-8999-999999999999"]);
ok("refus_id_inexistant", Boolean(r.erreur && /ETABLISSEMENT_INTROUVABLE/.test(r.erreur)), r.erreur);

// 11) confirmation incorrecte
r = await appelle(db, `select public.admin_reset_establishment($1,'ventes','Mauvais Nom',true) as r`, [A]);
ok("refus_nom_incorrect", Boolean(r.erreur && /NOM_DE_CONFIRMATION_INCORRECT/.test(r.erreur)), r.erreur);
const afterBadName = await snap(db, IDS, "afterBadName");
ok("nom_incorrect_aucun_effet_A", same(before0.A, afterBadName.A));
ok("nom_incorrect_aucun_effet_B", same(before0.B, afterBadName.B));

// 17) autorisations
await q(db, `select set_config('request.jwt.claim.sub',$1,false)`, [MGR]);
r = await appelle(db, `select public.admin_reset_establishment($1,'ventes','Garage Atlas',true) as r`, [A]);
ok("refus_manager", Boolean(r.erreur && /ACCES_REFUSE/.test(r.erreur)), r.erreur);
await q(db, `select set_config('request.jwt.claim.sub',$1,false)`, [EMP]);
r = await appelle(db, `select public.admin_reset_establishment($1,'ventes','Garage Atlas',true) as r`, [A]);
ok("refus_employe", Boolean(r.erreur && /ACCES_REFUSE/.test(r.erreur)), r.erreur);
await q(db, `select set_config('request.jwt.claim.sub','',false)`);
r = await appelle(db, `select public.admin_reset_establishment($1,'ventes','Garage Atlas',true) as r`, [A]);
ok("refus_anonyme", Boolean(r.erreur && /ACCES_REFUSE/.test(r.erreur)), r.erreur);
await q(db, `select set_config('request.jwt.claim.sub',$1,false)`, [SA]);

// 1) reset ventes A uniquement -> stock A inchangé, B/C inchangés
const stockABefore = before0.A.product_stock;
const ventesBavant = before0.B.sales;
const ventesCavant = before0.C.sales;
r = await q(db, `select public.admin_reset_establishment($1,'ventes',$2,true) as r`, [A, 'Garage Atlas']);
const repVentesA = r.rows[0].r;
ok("reset_ventes_A_ok", repVentesA.ok === true);
const afterVentesA = await snap(db, IDS, "afterVentesA");
ok("ventes_A_a_zero", afterVentesA.A.sales === 0 && afterVentesA.A.sale_items === 0 && afterVentesA.A.payments === 0);
ok("stock_A_inchange_apres_reset_ventes", afterVentesA.A.product_stock === stockABefore && afterVentesA.A.stock_moves === before0.A.stock_moves);
ok("documents_A_facture_liee_archivee_retiree", afterVentesA.A.documents_invoices === 0); // facture liée à la vente ciblée, archivée puis retirée
ok("cheques_A_inchanges_apres_reset_ventes", afterVentesA.A.cheques === before0.A.cheques);
ok("B_inchange_apres_reset_ventes_A", same(before0.B, afterVentesA.B));
ok("C_inchange_apres_reset_ventes_A", same(before0.C, afterVentesA.C));

// 2) reset stock B uniquement -> ventes B inchangées
r = await q(db, `select public.admin_reset_establishment($1,'stocks',$2,true) as r`, [B, 'Garage Souss']);
ok("reset_stock_B_ok", r.rows[0].r.ok === true);
const afterStockB = await snap(db, IDS, "afterStockB");
ok("stock_B_a_zero", afterStockB.B.stock_moves === 0 && Number(afterStockB.B.product_stock) === 0);
ok("ventes_B_inchangees_apres_reset_stock", afterStockB.B.sales === ventesBavant);
ok("A_inchange_apres_reset_stock_B", same(afterVentesA.A, afterStockB.A));
ok("C_inchange_apres_reset_stock_B", same(before0.C, afterStockB.C));

// 3) reset documents C uniquement
r = await q(db, `select public.admin_reset_establishment($1,'documents',$2,true) as r`, [C, 'Garage Agadir']);
ok("reset_documents_C_ok", r.rows[0].r.ok === true);
const afterDocsC = await snap(db, IDS, "afterDocsC");
ok("documents_C_a_zero", afterDocsC.C.documents_quotes === 0 && afterDocsC.C.documents_invoices === 0 && afterDocsC.C.documents_supplier_invoices === 0);
ok("ventes_C_inchangees_apres_reset_docs", afterDocsC.C.sales === before0.C.sales);
ok("A_inchange_apres_reset_docs_C", same(afterVentesA.A, afterDocsC.A));
ok("B_inchange_apres_reset_docs_C", same(afterStockB.B, afterDocsC.B));

// 4) reset chèques+historiques A uniquement
r = await q(db, `select public.admin_reset_establishment($1,'cheques',$2,true) as r`, [A, 'Garage Atlas']);
ok("reset_cheques_A_ok", r.rows[0].r.ok === true);
const afterChequesA = await snap(db, IDS, "afterChequesA");
ok("cheques_A_a_zero", afterChequesA.A.cheques === 0 && afterChequesA.A.cheque_events === 0 && afterChequesA.A.cheque_allocations === 0);
ok("ventes_A_restent_a_zero_mais_inchangees", afterChequesA.A.sales === 0);
ok("B_inchange_apres_reset_cheques_A", same(afterStockB.B, afterChequesA.B));
ok("C_inchange_apres_reset_cheques_A", same(afterDocsC.C, afterChequesA.C));

// 5) reset complet A -> B et C strictement inchangés
r = await q(db, `select public.admin_reset_establishment($1,'complet',$2,true) as r`, [A, 'Garage Atlas']);
ok("reset_complet_A_ok", r.rows[0].r.ok === true);
const afterCompletA = await snap(db, IDS, "afterCompletA");
ok("A_complet_zero_ops", afterCompletA.A.sales===0 && afterCompletA.A.stock_moves===0 && afterCompletA.A.cheques===0 && afterCompletA.A.documents_quotes===0 && afterCompletA.A.cash_sessions===0 && afterCompletA.A.interventions===0 && afterCompletA.A.files_active===0);
ok("A_complet_stock_zero", Number(afterCompletA.A.product_stock) === 0);
ok("A_conserve_produits", afterCompletA.A.products === before0.A.products);
ok("A_conserve_clients", afterCompletA.A.clients === before0.A.clients);
ok("A_conserve_fournisseurs", afterCompletA.A.suppliers === before0.A.suppliers);
ok("A_conserve_comptes", afterCompletA.A.profiles === before0.A.profiles); // manager+employé
ok("A_conserve_permissions", afterCompletA.A.permissions === before0.A.permissions);
ok("A_conserve_abonnements", afterCompletA.A.subscriptions === before0.A.subscriptions);
ok("B_strictement_inchange_apres_complet_A", same(afterStockB.B, afterCompletA.B));
ok("C_strictement_inchange_apres_complet_A", same(afterDocsC.C, afterCompletA.C));

// 6) reset complet B -> A et C non modifiés
r = await q(db, `select public.admin_reset_establishment($1,'complet',$2,true) as r`, [B, 'Garage Souss']);
ok("reset_complet_B_ok", r.rows[0].r.ok === true);
const afterCompletB = await snap(db, IDS, "afterCompletB");
ok("B_complet_zero_ops", afterCompletB.B.sales===0 && afterCompletB.B.stock_moves===0 && afterCompletB.B.cheques===0 && afterCompletB.B.documents_quotes===0);
ok("A_non_modifie_apres_complet_B", same(afterCompletA.A, afterCompletB.A));
ok("C_non_modifie_apres_complet_B", same(afterDocsC.C, afterCompletB.C));
ok("B_conserve_produits", afterCompletB.B.products === before0.B.products);
ok("B_conserve_comptes", afterCompletB.B.profiles === before0.B.profiles);

// 7) reset complet C
r = await q(db, `select public.admin_reset_establishment($1,'complet',$2,true) as r`, [C, 'Garage Agadir']);
ok("reset_complet_C_ok", r.rows[0].r.ok === true);
const afterCompletC = await snap(db, IDS, "afterCompletC");
ok("C_complet_zero_ops", afterCompletC.C.sales===0 && afterCompletC.C.cheques===0 && afterCompletC.C.stock_moves===0);
ok("A_non_modifie_apres_complet_C", same(afterCompletA.A, afterCompletC.A));
ok("B_non_modifie_apres_complet_C", same(afterCompletB.B, afterCompletC.B));

// 8) nouvel établissement D créé après installation -> reset D n'affecte pas A/B/C
await q(db, `insert into public.establishments(id,name,slug,plan,is_active) values ($1,'Garage Draa','draa','standard',true)`, [D]);
await q(db, `insert into public.subscriptions(establishment_id,plan_code,status) values ($1,'standard','active')`, [D]);
await q(db, `insert into public.permissions(establishment_id,role,module,can_view) values ($1,'manager','dashboard',true)`, [D]);
await q(db, `insert into public.clients(id,establishment_id,full_name,balance_due) values (gen_random_uuid(),$1,'Client D',50)`, [D]);
await q(db, `insert into public.products(id,establishment_id,name,sku,barcode,sale_price,stock) values (gen_random_uuid(),$1,'Produit D','SKU-d','BC-d',10,7)`, [D]);
const saleD = (await q(db, `insert into public.sales(establishment_id,reference,total,status) values ($1,'V-D',100,'paid') returning id`, [D])).rows[0].id;
await q(db, `insert into public.sale_items(establishment_id,sale_id,label,quantity,unit_price) values ($1,$2,'L',1,100)`, [D,saleD]);
await q(db, `insert into public.stock_movements(establishment_id,product_id,quantity,direction) values ($1,(select id from public.products where establishment_id=$1 limit 1),2,'in')`, [D]);
const snapBeforeD = await snap(db, IDS, "beforeDreset");
r = await q(db, `select public.admin_reset_establishment($1,'complet',$2,true) as r`, [D, 'Garage Draa']);
ok("reset_D_ok", r.rows[0].r.ok === true);
const snapAfterD = await snap(db, IDS, "afterDreset");
ok("D_sales_zero", (await scalar(db,`select count(*)::int n from public.sales where establishment_id=$1`,[D])).n === 0);
ok("D_stock_zero", Number((await scalar(db,`select coalesce(sum(stock),0) s from public.products where establishment_id=$1`,[D])).s) === 0);
ok("D_produit_conserve", (await scalar(db,`select count(*)::int n from public.products where establishment_id=$1`,[D])).n === 1);
ok("A_inchange_apres_reset_D", same(snapBeforeD.A, snapAfterD.A));
ok("B_inchange_apres_reset_D", same(snapBeforeD.B, snapAfterD.B));
ok("C_inchange_apres_reset_D", same(snapBeforeD.C, snapAfterD.C));

// 9) relation croisée / incohérente -> refus (ligne de vente de A pointant vers sale de B)
await q(db, `insert into public.sales(id,establishment_id,reference,total,status) values ($1,$2,'V-A2',10,'paid')`, ['aaaaaaaa-1111-4111-8111-111111111111', A]);
await q(db, `insert into public.sales(id,establishment_id,reference,total,status) values ($1,$2,'V-B2',10,'paid')`, ['bbbbbbbb-2222-4222-8222-222222222222', B]);
await q(db, `insert into public.sale_items(establishment_id,sale_id,label,quantity,unit_price) values ($1,$2,'CROISE',1,10)`, [A,'bbbbbbbb-2222-4222-8222-222222222222']); // incohérent
r = await appelle(db, `select public.admin_reset_establishment($1,'ventes',$2,true) as r`, [A,'Garage Atlas']);
ok("refus_relation_croisee", Boolean(r.erreur && /RELATION_CROISEE|PERIMETRE_NON_PROUVE/.test(r.erreur)), r.erreur);
// nettoyer l'incohérence + données de test (aucun reset exécuté)
await q(db, `delete from public.sale_items where establishment_id=$1 and label='CROISE'`, [A]);
await q(db, `delete from public.sales where id in ($1,$2)`, ['aaaaaaaa-1111-4111-8111-111111111111','bbbbbbbb-2222-4222-8222-222222222222']);

// 12) échec SQL -> rollback complet (on force via un trigger d'échec sur sales de A)
await q(db, `insert into public.sales(establishment_id,reference,total,status) values ($1,'V-A3',20,'paid')`, [A]);
const avantFail = await snap(db, [["A",A]], "avantFail").A;
await db.exec(`
  create or replace function public._fail_delete_sales() returns trigger language plpgsql as $$
  begin raise exception 'ECHEC_FORCE_TEST'; end; $$;
  create trigger trg_fail_delete_sales before delete on public.sales
  for each row when (old.establishment_id = '${A}') execute function public._fail_delete_sales();
`);
r = await appelle(db, `select public.admin_reset_establishment($1,'ventes',$2,true) as r`, [A,'Garage Atlas']);
ok("echec_declenche", Boolean(r.erreur && /ECHEC_FORCE_TEST/.test(r.erreur)), r.erreur);
const apresFail = await snap(db, [["A",A]], "apresFail").A;
ok("rollback_complet_apres_echec", same(avantFail, apresFail), JSON.stringify({avantFail,apresFail}));
await db.exec(`drop trigger if exists trg_fail_delete_sales on public.sales; drop function if exists public._fail_delete_sales();`);

// 13) double exécution
r = await q(db, `select public.admin_reset_establishment($1,'ventes',$2,true) as r`, [A,'Garage Atlas']);
ok("reexecution_1_ok", r.rows[0].r.ok === true);
r = await q(db, `select public.admin_reset_establishment($1,'ventes',$2,true) as r`, [A,'Garage Atlas']);
ok("reexecution_2_ok_noop", r.rows[0].r.ok === true);
const afterDouble = (await snap(db, [["A",A]], "afterDouble")).A;
ok("double_exec_zero_residu", afterDouble.sales===0 && afterDouble.payments===0 && afterDouble.sale_items===0);

// 16) journal d'audit
const audit = await q(db, `select action, entity, payload_json->>'etablissement_nom' as nom, payload_json->>'type_reinitialisation' as mode, payload_json->>'resultat' as resultat from public.audit_log where establishment_id=$1 and action='reset_establishment_operations' order by created_at asc`, [A]);
ok("audit_present_A", audit.rows.length >= 2);
ok("audit_contient_nom", audit.rows.some(x => x.nom === 'Garage Atlas'));
ok("audit_contient_mode", audit.rows.some(x => x.mode === 'ventes'));
ok("audit_resultat_ok", audit.rows.every(x => x.resultat === 'ok'));

// 15) fichiers Storage registre retiré uniquement pour la cible (D a été reset complet)
const filesA = Number((await scalar(db,`select count(*)::int n from public.establishment_storage_files where establishment_id=$1 and deleted_at is null`,[A])).n);
const filesB = Number((await scalar(db,`select count(*)::int n from public.establishment_storage_files where establishment_id=$1 and deleted_at is null`,[B])).n);
ok("fichiers_A_retires_apres_complet", filesA === 0); // A a eu reset complet
ok("fichiers_B_retires_apres_complet", filesB === 0); // B reset complet
// C reset complet aussi
const filesC = Number((await scalar(db,`select count(*)::int n from public.establishment_storage_files where establishment_id=$1 and deleted_at is null`,[C])).n);
ok("fichiers_C_retires_apres_complet", filesC === 0);

console.log("\nSNAPSHOT FINAL", JSON.stringify(await snap(db, IDS, "final")));
console.log(process.exitCode ? "ECHEC_GLOBAL" : "SUCCES_GLOBAL");

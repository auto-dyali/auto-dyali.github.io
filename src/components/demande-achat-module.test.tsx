import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DemandeAchatModule, produitBrutVersCatalogue } from "./demande-achat-module";

/* ------------------------------------------------------------------ */
/* Mock Supabase — état hoisté (vi.mock est hissé avant les imports)  */
/* ------------------------------------------------------------------ */

type Res = { data: unknown; error: { message: string } | null };

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Res>,
  eqCalls: {} as Record<string, string[]>,
  rpcCalls: [] as { fn: string; args: Record<string, unknown> | undefined }[],
  rpcResults: {} as Record<string, unknown>,
  rpcErrors: {} as Record<string, { message: string }>,
  uid: { current: "user-emp" as string | null }
}));

vi.mock("@/lib/supabase-browser", () => ({
  supabase: {
    from: (table: string) => {
      if (!h.eqCalls[table]) h.eqCalls[table] = [];
      const eqs = h.eqCalls[table];
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "insert", "update", "delete"]) {
        chain[m] = (...args: unknown[]) => {
          if (m === "eq") eqs.push(`${String(args[0])}=${String(args[1])}`);
          return chain;
        };
      }
      chain.then = (resolve: (v: Res) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(h.tables[table] ?? { data: [], error: null }).then(resolve, reject);
      return chain;
    },
    rpc: (fn: string, args?: Record<string, unknown>) => {
      h.rpcCalls.push({ fn, args });
      if (h.rpcErrors[fn]) return Promise.resolve({ data: null, error: h.rpcErrors[fn] });
      return Promise.resolve({
        data: fn in h.rpcResults ? h.rpcResults[fn] : { ok: true },
        error: null
      });
    },
    auth: {
      getUser: () =>
        Promise.resolve({ data: { user: h.uid.current ? { id: h.uid.current } : null } })
    }
  }
}));

/* ------------------------------------------------------------------ */
/* Fixtures (données fictives, non issues de STAGING)                 */
/* ------------------------------------------------------------------ */

const EST = "est-1";
const UID_EMP = "user-emp";
const UID_MGR = "user-mgr";

const PRODUITS = [
  { id: "prod-1", name: "Filtre à huile MANN", sku: "FIL-1", brand: "MANN", manufacturer_ref: "MH-FIL-1", category: "filtre", purchase_price: 50, tax_rate: 20, stock: 5, is_active: true },
  { id: "prod-2", name: "Batterie 70Ah VARTA", sku: "BAT-1", brand: "VARTA", manufacturer_ref: "MH-BAT-1", category: "batterie", purchase_price: 1500, tax_rate: 20, stock: 2, is_active: true }
];

const FOURNISSEURS = [
  { id: "sup-1", name: "Auto Parts SARL" },
  { id: "sup-2", name: "Meca Distribution" }
];

const PROFILS = [
  { id: UID_MGR, full_name: "Marie Manager", email: null, role: "manager" },
  { id: UID_EMP, full_name: "Paul Employé", email: null, role: "employee" }
];

function demande(overrides: Record<string, unknown>) {
  return {
    id: "req-x",
    request_key: "DA-000",
    establishment_id: EST,
    requester_id: UID_EMP,
    supplier_id: null,
    supplier_name: null,
    status: "brouillon",
    subject: "Sujet par défaut",
    urgency: "normale",
    total_amount: 100,
    notes: null,
    validated_by: null,
    validated_at: null,
    refusal_reason: null,
    converted_to_po_id: null,
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    ...overrides
  };
}

const LIGNES = [
  { id: "lig-1", request_id: "req-1", product_id: "prod-1", kind: "product", label: "Filtre à huile MANN", quantity: 2, unit_price: 50, discount_pct: 0, tva_pct: 20 }
];

const EVENEMENTS = [
  { id: "evt-1", request_id: "req-1", actor_id: UID_EMP, actor_name: null, event_type: "creation", from_status: null, to_status: "brouillon", payload: { subject: "Filtres atelier" }, created_at: "2026-12-20T10:00:00Z" }
];

function monterFixtures(opts?: { role?: "employee" | "manager"; uid?: string }) {
  const role = opts?.role ?? "employee";
  h.uid.current = opts?.uid ?? (role === "manager" ? UID_MGR : UID_EMP);
  h.rpcResults.get_my_profile = [{ establishment_id: EST, role }];
  h.rpcResults.creer_demande_achat = { ok: true, request_id: "req-new", request_key: "DA-999", status: "brouillon", total_amount: 0 };
  h.rpcResults.convertir_demande_en_commande = { ok: true, reference: "BC-2026-4242", status: "convertie" };
  h.tables.profiles = { data: PROFILS, error: null };
  h.tables.suppliers = { data: FOURNISSEURS, error: null };
  h.tables.products = { data: PRODUITS, error: null };
  h.tables.supplier_purchase_request_lines = { data: LIGNES, error: null };
  h.tables.supplier_purchase_request_events = { data: EVENEMENTS, error: null };
  h.tables.supplier_purchase_requests = {
    data: [
      demande({ id: "req-1", request_key: "DA-001", status: "brouillon", subject: "Filtres atelier", requester_id: UID_EMP }),
      demande({ id: "req-2", request_key: "DA-002", status: "demandee", subject: "Batteries hiver", requester_id: UID_EMP, supplier_id: "sup-1", total_amount: 1200 }),
      demande({ id: "req-3", request_key: "DA-003", status: "validee", subject: "Sans fournisseur", requester_id: UID_MGR, supplier_id: null }),
      demande({ id: "req-4", request_key: "DA-004", status: "validee", subject: "Avec fournisseur", requester_id: UID_EMP, supplier_id: "sup-2", total_amount: 3000 })
    ],
    error: null
  };
}

async function attendreChargement() {
  await screen.findByText("DA-001");
}

function ligneDe(key: string): HTMLElement {
  const cellule = screen.getByText(key);
  const tr = cellule.closest("tr");
  if (!tr) throw new Error(`Ligne ${key} introuvable`);
  return tr;
}

/** Valeur d'une carte KPI (label → valeur), via le <p> porteur du libellé. */
function valeurKPI(label: string): string | null {
  const pLabel = screen.getByText(label, { selector: "p" });
  const carte = pLabel.closest("div");
  const ps = carte?.querySelectorAll("p") ?? [];
  return ps[1]?.textContent ?? null;
}

/* ------------------------------------------------------------------ */
/* Tests : mapping pur                                                 */
/* ------------------------------------------------------------------ */

describe("produitBrutVersCatalogue — mapping colonnes réelles products", () => {
  it("convertit le prix d'achat réel en centimes et lit TVA/stock réels", () => {
    const p = produitBrutVersCatalogue({
      id: "x1", name: "Produit", brand: "BOSCH", manufacturer_ref: "MR-1", sku: "SKU-1",
      category: "FILTRE", purchase_price: 50.005, tax_rate: 20, stock: 7
    });
    expect(p.prixUnitaireCent).toBe(5001); // 50.005 × 100 arrondi — prix RÉEL, jamais 0 artificiel
    expect(p.tauxTva).toBe(20);
    expect(p.stock).toBe(7);
    expect(p.categorie).toBe("filtre"); // normalisée minuscules (contrainte base)
    expect(p.marque).toBe("BOSCH");
    expect(p.modele).toBe("MR-1");
    expect(p.reference).toBe("SKU-1");
  });

  it("tombe sur manufacturer_ref quand SKU absent, et gère les valeurs nulles", () => {
    const p = produitBrutVersCatalogue({ id: "x2", name: "N", brand: null, manufacturer_ref: "MR-2", sku: null, category: null, purchase_price: null, tax_rate: null, stock: null });
    expect(p.reference).toBe("MR-2");
    expect(p.prixUnitaireCent).toBe(0); // pas de prix en base → 0 honnête
    expect(p.categorie).toBe("autres");
    expect(p.marque).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Tests : intégration module (mock Supabase)                          */
/* ------------------------------------------------------------------ */

describe("DemandeAchatModule — isolation, catalogue réel et parcours métier", () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    vi.clearAllMocks();
    h.tables = {};
    h.eqCalls = {};
    h.rpcCalls = [];
    h.rpcResults = {};
    h.rpcErrors = {};
    h.uid.current = UID_EMP;
    user = userEvent.setup();
  });

  it("isole le catalogue par établissement (filtre explicite) et appelle get_my_profile", async () => {
    monterFixtures({ role: "employee" });
    render(<DemandeAchatModule />);
    await attendreChargement();

    expect(h.rpcCalls.some((c) => c.fn === "get_my_profile")).toBe(true);
    expect(h.eqCalls.products).toContain(`establishment_id=${EST}`);
    expect(h.eqCalls.products).toContain("is_active=true");
    expect(h.eqCalls.products.filter((c) => c.startsWith("establishment_id="))).toHaveLength(1);
  });

  it("pré-remplit le PRIX RÉEL et la TVA, puis transmet le véritable product_id", async () => {
    monterFixtures({ role: "employee" });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(screen.getByRole("button", { name: /nouvelle demande/i }));
    await user.type(screen.getByPlaceholderText(/Achat de 10 filtres/i), "Achat filtres");

    await user.selectOptions(screen.getByRole("combobox", { name: /type/i }), "filtre");
    await user.selectOptions(screen.getByRole("combobox", { name: /^marque$/i }), "MANN");
    await user.selectOptions(screen.getByRole("combobox", { name: /modèle|désignation/i }), "Filtre à huile MANN");
    await user.selectOptions(screen.getByRole("combobox", { name: /produit réel/i }), "prod-1");

    // Prix réel (purchase_price 50 → 5000 centimes → 50) et TVA réelle (20)
    // (inputs type=number → jest-dom compare des NOMBRES)
    expect(screen.getByPlaceholderText("PU HT")).toHaveValue(50);
    expect(screen.getByPlaceholderText("TVA %")).toHaveValue(20);

    await user.click(screen.getByRole("button", { name: /créer la demande/i }));

    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "creer_demande_achat")).toBe(true);
    });
    const appel = h.rpcCalls.find((c) => c.fn === "creer_demande_achat")!;
    const lignes = appel.args?.p_lignes as Record<string, unknown>[];
    expect(appel.args?.p_lignes).toBeDefined(); // nom de paramètre conforme à la RPC 0093
    expect(lignes).toHaveLength(1);
    expect(lignes[0].product_id).toBe("prod-1"); // véritable id du catalogue STOCK
    expect(lignes[0].unit_price).toBe(50);
    expect(lignes[0].tva_pct).toBe(20);
    expect(lignes[0].kind).toBe("product");

    // Notice avec la clé lisible (request_key), pas l'UUID
    expect(await screen.findByText(/DA-999 créée/)).toBeInTheDocument();
  });

  it("Déduplication serveur : même demande renvoyée → message exact et ouverture de la demande existante", async () => {
    monterFixtures({ role: "employee" });
    h.rpcResults.creer_demande_achat = {
      ok: true, request_id: "req-1", request_key: "DA-001",
      status: "brouillon", total_amount: 100, deduplicated: true
    };
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(screen.getByRole("button", { name: /nouvelle demande/i }));
    await user.type(screen.getByPlaceholderText(/Achat de 10 filtres/i), "Achat filtres bis");

    await user.selectOptions(screen.getByRole("combobox", { name: /type/i }), "filtre");
    await user.selectOptions(screen.getByRole("combobox", { name: /^marque$/i }), "MANN");
    await user.selectOptions(screen.getByRole("combobox", { name: /modèle|désignation/i }), "Filtre à huile MANN");
    await user.selectOptions(screen.getByRole("combobox", { name: /produit réel/i }), "prod-1");
    await user.click(screen.getByRole("button", { name: /créer la demande/i }));

    // Message exact demandé et demande existante ouverte (panneau de détail)
    expect(await screen.findByText("Cette demande existe déjà. La demande existante a été ouverte.")).toBeInTheDocument();
    expect(screen.queryByText(/DA-999 créée/)).not.toBeInTheDocument();
  });

  it("Employé : voit Soumettre/Annuler sur SA demande brouillon, jamais Valider/Refuser", async () => {
    monterFixtures({ role: "employee", uid: UID_EMP });
    render(<DemandeAchatModule />);
    await attendreChargement();

    const ligne1 = ligneDe("DA-001");
    expect(within(ligne1).getByRole("button", { name: /^soumettre$/i })).toBeInTheDocument();
    expect(within(ligne1).getByRole("button", { name: /^annuler$/i })).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: /^valider$/i })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: /^refuser$/i })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: /créer bc/i })).toHaveLength(0);
  });

  it("Manager : Valider/Refuser sur demandes en attente, Soumettre sur brouillon, pas d'Annuler, Créer BC selon fournisseur", async () => {
    monterFixtures({ role: "manager", uid: UID_MGR });
    render(<DemandeAchatModule />);
    await attendreChargement();

    const ligne2 = ligneDe("DA-002");
    expect(within(ligne2).getByRole("button", { name: /^valider$/i })).toBeInTheDocument();
    expect(within(ligne2).getByRole("button", { name: /^refuser$/i })).toBeInTheDocument();
    const ligne1 = ligneDe("DA-001");
    expect(within(ligne1).getByRole("button", { name: /^soumettre$/i })).toBeInTheDocument();
    // Le Manager n'est pas demandeur (DA-001/DA-002 à Paul) → pas d'Annuler
    expect(screen.queryAllByRole("button", { name: /^annuler$/i })).toHaveLength(0);
    // DA-004 (validee + fournisseur) → Créer BC ; DA-003 (validee sans fournisseur) → masqué
    expect(within(ligneDe("DA-004")).getByRole("button", { name: /créer bc/i })).toBeInTheDocument();
    expect(within(ligneDe("DA-003")).queryByRole("button", { name: /créer bc/i })).not.toBeInTheDocument();
  });

  it("Validation Manager via modale : motif transmis à valider_demande_achat", async () => {
    monterFixtures({ role: "manager", uid: UID_MGR });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-002")).getByRole("button", { name: /^valider$/i }));
    const modale = await screen.findByRole("dialog", { name: /valider la demande/i });
    await user.type(within(modale).getByPlaceholderText(/Budget validé/i), "OK budget décembre");
    await user.click(within(modale).getByRole("button", { name: /confirmer la validation/i }));

    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "valider_demande_achat")).toBe(true);
    });
    expect(h.rpcCalls.find((c) => c.fn === "valider_demande_achat")!.args).toEqual({
      p_request_id: "req-2",
      p_motif: "OK budget décembre"
    });
  });

  it("Refus : motif obligatoire bloqué côté UI, puis transmis à refuser_demande_achat", async () => {
    monterFixtures({ role: "manager", uid: UID_MGR });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-002")).getByRole("button", { name: /^refuser$/i }));
    const modale = await screen.findByRole("dialog", { name: /refuser la demande/i });

    // Confirmation sans motif : erreur UI, aucun appel RPC
    await user.click(within(modale).getByRole("button", { name: /confirmer le refus/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/motif de refus est obligatoire/i);
    expect(h.rpcCalls.some((c) => c.fn === "refuser_demande_achat")).toBe(false);

    // Avec motif : RPC appelée avec le bon payload
    await user.type(within(modale).getByPlaceholderText(/Budget non prévu/i), "Budget non prévu ce trimestre");
    await user.click(within(modale).getByRole("button", { name: /confirmer le refus/i }));
    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "refuser_demande_achat")).toBe(true);
    });
    expect(h.rpcCalls.find((c) => c.fn === "refuser_demande_achat")!.args).toEqual({
      p_request_id: "req-2",
      p_motif: "Budget non prévu ce trimestre"
    });
  });

  it("Soumission par le demandeur (brouillon → demandee) via soumettre_demande_achat", async () => {
    monterFixtures({ role: "employee", uid: UID_EMP });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-001")).getByRole("button", { name: /^soumettre$/i }));
    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "soumettre_demande_achat")).toBe(true);
    });
    expect(h.rpcCalls.find((c) => c.fn === "soumettre_demande_achat")!.args).toEqual({ p_request_id: "req-1" });
    expect(await screen.findByText(/DA-001 soumise à validation/)).toBeInTheDocument();
  });

  it("Annulation par le demandeur via modale (motif optionnel) → annuler_demande_achat", async () => {
    monterFixtures({ role: "employee", uid: UID_EMP });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-001")).getByRole("button", { name: /^annuler$/i }));
    const modale = await screen.findByRole("dialog", { name: /annuler la demande/i });
    await user.type(within(modale).getByPlaceholderText(/Plus nécessaire/i), "Plus nécessaire");
    await user.click(within(modale).getByRole("button", { name: /confirmer l['’]annulation/i }));

    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "annuler_demande_achat")).toBe(true);
    });
    expect(h.rpcCalls.find((c) => c.fn === "annuler_demande_achat")!.args).toEqual({
      p_request_id: "req-1",
      p_motif: "Plus nécessaire"
    });
  });

  it("Conversion en BC : modale de confirmation puis convertir_demande_en_commande", async () => {
    monterFixtures({ role: "manager", uid: UID_MGR });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-004")).getByRole("button", { name: /créer bc/i }));
    const modale = await screen.findByRole("dialog", { name: /convertir en bon de commande/i });
    expect(modale).toHaveTextContent("DA-004");
    await user.click(within(modale).getByRole("button", { name: /confirmer la conversion/i }));

    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "convertir_demande_en_commande")).toBe(true);
    });
    expect(h.rpcCalls.find((c) => c.fn === "convertir_demande_en_commande")!.args).toEqual({ p_request_id: "req-4" });
    expect(await screen.findByText(/BC-2026-4242/)).toBeInTheDocument();
  });

  it("Détail : lignes et historique chargés réellement, fermeture par le bouton ×", async () => {
    monterFixtures({ role: "employee", uid: UID_EMP });
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-001")).getByRole("button", { name: /^voir$/i }));
    const dialogue = await screen.findByRole("dialog", { name: /détail de la demande/i });

    // Lignes réellement affichées (supplier_purchase_request_lines)
    expect(within(dialogue).getByText("Filtre à huile MANN")).toBeInTheDocument();
    expect(within(dialogue).getByText("Produit")).toBeInTheDocument();
    // Historique réellement affiché (supplier_purchase_request_events)
    expect(within(dialogue).getByText("creation")).toBeInTheDocument();
    expect(within(dialogue).getAllByText("Paul Employé").length).toBeGreaterThan(0);

    // Fermeture par le ×
    await user.click(within(dialogue).getByRole("button", { name: /fermer le détail/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /détail de la demande/i })).not.toBeInTheDocument();
    });
  });

  it("Affectation fournisseur : débloque la conversion (affecter_fournisseur_demande)", async () => {
    monterFixtures({ role: "manager", uid: UID_MGR });
    render(<DemandeAchatModule />);
    await attendreChargement();

    // DA-003 : validée SANS fournisseur → hint + bloc d'affectation
    await user.click(within(ligneDe("DA-003")).getByRole("button", { name: /^voir$/i }));
    const dialogue = await screen.findByRole("dialog", { name: /détail de la demande/i });
    expect(within(dialogue).getByText(/requis pour la conversion/i)).toBeInTheDocument();

    await user.selectOptions(within(dialogue).getByRole("combobox", { name: /fournisseur à affecter/i }), "sup-2");
    await user.click(within(dialogue).getByRole("button", { name: /^affecter$/i }));

    await waitFor(() => {
      expect(h.rpcCalls.some((c) => c.fn === "affecter_fournisseur_demande")).toBe(true);
    });
    expect(h.rpcCalls.find((c) => c.fn === "affecter_fournisseur_demande")!.args).toEqual({
      p_request_id: "req-3",
      p_supplier_id: "sup-2"
    });
  });

  it("Erreur RPC : message clair en role=alert, interface intacte", async () => {
    monterFixtures({ role: "manager", uid: UID_MGR });
    h.rpcErrors.refuser_demande_achat = { message: "Seul un Manager peut refuser une demande d'achat." };
    render(<DemandeAchatModule />);
    await attendreChargement();

    await user.click(within(ligneDe("DA-002")).getByRole("button", { name: /^refuser$/i }));
    const modale = await screen.findByRole("dialog", { name: /refuser la demande/i });
    await user.type(within(modale).getByPlaceholderText(/Budget non prévu/i), "test");
    await user.click(within(modale).getByRole("button", { name: /confirmer le refus/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Seul un Manager peut refuser");
  });

  it("Indicateurs (KPI) : compteurs exacts par statut", async () => {
    monterFixtures({ role: "employee", uid: UID_EMP });
    render(<DemandeAchatModule />);
    await attendreChargement();

    expect(valeurKPI("Total")).toBe("4");
    expect(valeurKPI("En attente")).toBe("2"); // brouillon + demandee
    expect(valeurKPI("Validées")).toBe("2");
    expect(valeurKPI("Converties")).toBe("0");
    expect(valeurKPI("Refusées / annulées")).toBe("0");
  });
});

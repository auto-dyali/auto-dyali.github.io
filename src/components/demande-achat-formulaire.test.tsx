import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemandeAchatFormulaire } from './demande-achat-formulaire';
import { CATEGORIES_BDD } from '@/modules/new-pos/core/categories';
import type { Produit } from '@/modules/new-pos/types';

const rpcMock = vi.fn().mockResolvedValue({
  data: { ok: true, request_id: 'test-123' },
  error: null
});

vi.mock('@/lib/supabase-browser', () => ({
  supabase: {
    rpc: rpcMock
  }
}));

/* --- Fixtures de test (données fictives, non issues de STAGING) --- */

const CATALOGUE_TEST: Produit[] = [
  { id: "p-001", nom: "Filtre à huile MANN", reference: "FIL-HU-001", marque: "MANN", categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 1200, tauxTva: 20, stock: 50, source: "test" },
  { id: "p-002", nom: "Filtre à huile BOSCH", reference: "FIL-HU-002", marque: "BOSCH", categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 1500, tauxTva: 20, stock: 30, source: "test" },
  { id: "p-003", nom: "Filtre à habitacle MANN", reference: "FIL-HAB-001", marque: "MANN", categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 900, tauxTva: 20, stock: 40, source: "test" },
  { id: "p-004", nom: "Batterie 70Ah VARTA", reference: "BAT-001", marque: "VARTA", categorie: "batterie", familles: ["batterie"], prixUnitaireCent: 15000, tauxTva: 20, stock: 10, source: "test" }
];

const FOURNISSEURS_TEST = [
  { id: "f-001", name: "Auto Parts SARL" },
  { id: "f-002", name: "Meca Distribution" }
];

/* --- Helpers d'accès aux sélecteurs accessibles --- */

function getTypeSelect() {
  return screen.getByRole("combobox", { name: /type/i }) as HTMLSelectElement;
}

function getMarqueSelect() {
  return screen.getByRole("combobox", { name: /marque/i }) as HTMLSelectElement;
}

function getModeleSelect() {
  return screen.getByRole("combobox", { name: /modèle|désignation/i }) as HTMLSelectElement;
}

function getProduitSelect() {
  return screen.getByRole("combobox", { name: /produit réel/i }) as HTMLSelectElement;
}

type PayloadAchat = {
  supplier_id: string | null;
  subject: string;
  urgency: string;
  notes: string | null;
  lignes: {
    label: string;
    kind: "product" | "service";
    product_id: string | null;
    quantity: number;
    unit_price: number;
    discount_pct: number;
    tva_pct: number;
  }[];
};

function renderFormulaire(catalogue: Produit[] = CATALOGUE_TEST) {
  let payloadCapture: PayloadAchat | null = null;
  const utils = render(
    <DemandeAchatFormulaire
      catalogue={catalogue}
      fournisseurs={FOURNISSEURS_TEST}
      onSubmit={(payload) => { payloadCapture = payload; }}
      onAnnuler={() => {}}
      saving={false}
    />
  );
  return { ...utils, getPayload: () => payloadCapture };
}

describe("DemandeAchatFormulaire — intégration cascade STOCK", () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    vi.clearAllMocks();
    user = userEvent.setup();
  });

  it("affiche les 22 catégories canoniques dans le sélecteur TYPE", () => {
    renderFormulaire(CATALOGUE_TEST);
    const typeSelect = getTypeSelect();
    expect(typeSelect).toBeInTheDocument();
    const optionValues = Array.from(typeSelect.querySelectorAll('option'))
      .map(o => o.value)
      .filter(v => v !== "");
    expect(optionValues).toHaveLength(22);
    expect(optionValues.sort()).toEqual([...CATEGORIES_BDD].sort());
  });

  it("sélectionne une catégorie, puis une marque, puis un modèle, puis un produit", async () => {
    renderFormulaire(CATALOGUE_TEST);

    await user.selectOptions(getTypeSelect(), "filtre");

    const marqueSelect = getMarqueSelect();
    const marqueOptions = Array.from(marqueSelect.options).map(o => o.value).filter(v => v !== "");
    expect(marqueOptions).toContain('MANN');
    expect(marqueOptions).toContain('BOSCH');

    await user.selectOptions(getMarqueSelect(), "MANN");

    const modeleSelect = getModeleSelect();
    const modeleOptions = Array.from(modeleSelect.options).map(o => o.value).filter(v => v !== "");
    expect(modeleOptions).toContain('Filtre à huile MANN');

    await user.selectOptions(getModeleSelect(), "Filtre à huile MANN");

    const produitSelect = getProduitSelect();
    const produitOptions = Array.from(produitSelect.options).map(o => o.value).filter(v => v !== "");
    expect(produitOptions).toContain('p-001');
  });

  it("conserve le véritable identifiant produit après sélection complète", async () => {
    renderFormulaire(CATALOGUE_TEST);

    await user.selectOptions(getTypeSelect(), "filtre");
    await user.selectOptions(getMarqueSelect(), "MANN");
    await user.selectOptions(getModeleSelect(), "Filtre à huile MANN");
    await user.selectOptions(getProduitSelect(), "p-001");

    expect(getProduitSelect().value).toBe('p-001');
  });

  it("réinitialise marque, modèle et produit quand la catégorie change", async () => {
    renderFormulaire(CATALOGUE_TEST);

    await user.selectOptions(getTypeSelect(), "filtre");
    await user.selectOptions(getMarqueSelect(), "MANN");
    await user.selectOptions(getModeleSelect(), "Filtre à huile MANN");
    await user.selectOptions(getProduitSelect(), "p-001");

    // Changer de catégorie
    await user.selectOptions(getTypeSelect(), "batterie");

    // Marque réinitialisée : valeur vide et MANN absent des options
    expect(getMarqueSelect().value).toBe('');
    const newMarqueOptions = Array.from(getMarqueSelect().options).map(o => o.value).filter(v => v !== "");
    expect(newMarqueOptions).not.toContain('MANN');
    expect(newMarqueOptions).toContain('VARTA');

    // Le select MODÈLE n'existe plus (marque = null)
    expect(screen.queryByRole("combobox", { name: /modèle|désignation/i })).not.toBeInTheDocument();

    // Le select PRODUIT n'existe plus
    expect(screen.queryByRole("combobox", { name: /produit réel/i })).not.toBeInTheDocument();
  });

  it("réinitialise modèle et produit quand la marque change", async () => {
    renderFormulaire(CATALOGUE_TEST);

    await user.selectOptions(getTypeSelect(), "filtre");
    await user.selectOptions(getMarqueSelect(), "MANN");
    await user.selectOptions(getModeleSelect(), "Filtre à huile MANN");
    await user.selectOptions(getProduitSelect(), "p-001");

    // Changer de marque
    await user.selectOptions(getMarqueSelect(), "BOSCH");

    // Marque = BOSCH
    expect(getMarqueSelect().value).toBe('BOSCH');

    // Modèle réinitialisé : valeur vide et "Filtre à huile MANN" absent
    expect(getModeleSelect().value).toBe('');
    const newModeleOptions = Array.from(getModeleSelect().options).map(o => o.value).filter(v => v !== "");
    expect(newModeleOptions).not.toContain('Filtre à huile MANN');
    expect(newModeleOptions).toContain('Filtre à huile BOSCH');

    // Le select PRODUIT n'existe plus (modele = null)
    expect(screen.queryByRole("combobox", { name: /produit réel/i })).not.toBeInTheDocument();
  });

  it("réinitialise le produit quand le modèle change", async () => {
    renderFormulaire(CATALOGUE_TEST);

    await user.selectOptions(getTypeSelect(), "filtre");
    await user.selectOptions(getMarqueSelect(), "MANN");
    await user.selectOptions(getModeleSelect(), "Filtre à huile MANN");
    await user.selectOptions(getProduitSelect(), "p-001");

    // Changer de modèle vers un autre modèle réellement disponible
    await user.selectOptions(getModeleSelect(), "Filtre à habitacle MANN");

    // Produit réinitialisé
    expect(getProduitSelect().value).toBe('');
  });

  it("transmet le product_id réel dans le payload de soumission", async () => {
    const { getPayload } = renderFormulaire(CATALOGUE_TEST);

    const sujetInput = screen.getByPlaceholderText(/Achat de 10 filtres/i);
    await user.type(sujetInput, "Achat filtres");

    await user.selectOptions(getTypeSelect(), "filtre");
    await user.selectOptions(getMarqueSelect(), "MANN");
    await user.selectOptions(getModeleSelect(), "Filtre à huile MANN");
    await user.selectOptions(getProduitSelect(), "p-001");

    const submitBtn = screen.getByRole("button", { name: /créer la demande/i });
    await user.click(submitBtn);

    const payload = getPayload();
    expect(payload).not.toBeNull();
    expect(payload?.lignes).toHaveLength(1);
    expect(payload?.lignes[0].product_id).toBe("p-001");
    expect(payload?.lignes[0].kind).toBe("product");
  });
});
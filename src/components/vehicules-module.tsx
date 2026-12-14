"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ComboRecherche } from "@/components/combo-recherche";
import { SelectionVehicule, VEHICULE_VIDE, type ValeurVehicule } from "@/components/selection-vehicule";

const CARBURANT_PAR_ENERGIE: Record<string, string> = {
  essence: "essence",
  diesel: "diesel",
  gpl: "gpl",
  hybride: "hybride",
  hybride_rechargeable: "hybride",
  electrique: "electrique",
};
import { objetModifie, peutAbandonner } from "@/lib/form-annulation";

type Vehicle = {
  id: string;
  plate: string;
  brand: string;
  model: string;
  year: number | null;
  vin: string | null;
  fuel_type: string | null;
  mileage: number;
  status: string;
  clients: { full_name: string } | null;
};
type ClientOption = { id: string; full_name: string };

const statusLabel: Record<string, string> = { active: "Actif", in_atelier: "En atelier", delivered: "Livré" };
const CARBURANTS = [
  { value: "essence", label: "Essence" },
  { value: "diesel", label: "Diesel" },
  { value: "hybride", label: "Hybride" },
  { value: "electrique", label: "Électrique" },
  { value: "gpl", label: "GPL" },
];

const FORM_VIDE = {
  plate: "",
  brand: "",
  model: "",
  year: "",
  mileage: "0",
  vin: "",
  fuel: "",
  status: "active",
  clientId: "",
};

export function VehiculesModule() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(FORM_VIDE);
  const [selection, setSelection] = useState<ValeurVehicule>(VEHICULE_VIDE);

  async function loadVehicles() {
    if (!supabase) {
      setError("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    const [{ data: vehicleData, error: vehicleError }, { data: clientData, error: clientError }] = await Promise.all([
      supabase
        .from("vehicles")
        .select("id, plate, brand, model, year, vin, fuel_type, mileage, status, clients(full_name)")
        .order("created_at", { ascending: false }),
      supabase.from("clients").select("id, full_name").order("full_name"),
    ]);
    if (vehicleError || clientError) {
      setError(vehicleError?.message ?? clientError?.message ?? "Impossible de charger les véhicules.");
    } else {
      setVehicles((vehicleData ?? []) as unknown as Vehicle[]);
      setClients(clientData ?? []);
    }
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadVehicles(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function addVehicle(event: FormEvent) {
    event.preventDefault();
    if (saving) return; // anti double-soumission (Entrée)
    if (!supabase) return;
    setSaving(true);
    setError(null);
    const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
    const establishmentId = profileRows?.[0]?.establishment_id;
    if (profileError || !establishmentId) {
      setError("Établissement Manager introuvable.");
      setSaving(false);
      return;
    }
    const { error: insertError } = await supabase.from("vehicles").insert({
      establishment_id: establishmentId,
      client_id: form.clientId,
      plate: form.plate.trim().toUpperCase(),
      brand: form.brand.trim(),
      model: form.model.trim(),
      year: form.year ? Number(form.year) : null,
      vin: form.vin.trim().toUpperCase() || null,
      fuel_type: form.fuel || null,
      mileage: Number(form.mileage || 0),
      status: form.status,
    });
    if (insertError) setError(insertError.message);
    else {
      setForm(FORM_VIDE);
      setSelection(VEHICULE_VIDE);
      setOpen(false);
      await loadVehicles();
    }
    setSaving(false);
  }

  const filtered = vehicles.filter((vehicle) =>
    `${vehicle.plate} ${vehicle.brand} ${vehicle.model} ${vehicle.vin ?? ""} ${vehicle.clients?.full_name ?? ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Parc automobile Supabase</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Véhicules</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">Fiches véhicules liées aux clients, à l’atelier et à l’historique d’entretien.</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="btn-or min-h-11 px-5 text-sm">+ Nouveau véhicule</button>
      </div>

      {error && <p role="alert" className="mb-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{error}</p>}

      <section className="carte overflow-hidden">
        <div className="border-b border-[#8FB59B]/10 p-4">
          <input
            className="champ min-h-11"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher : plaque, marque, modèle, VIN, client…"
            aria-label="Rechercher un véhicule"
          />
        </div>
        {loading ? (
          <p className="p-8 text-center text-sm text-[#A7B7A8]">Chargement des véhicules…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-4 py-3">Véhicule</th>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Année</th>
                  <th className="px-4 py-3">Kilométrage</th>
                  <th className="px-4 py-3">Carburant</th>
                  <th className="px-4 py-3">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {filtered.map((vehicle) => (
                  <tr key={vehicle.id}>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-[#E8ECE8]">{vehicle.brand} {vehicle.model}</p>
                      <p className="text-xs text-[#A7B7A8]">{vehicle.plate}{vehicle.vin ? ` · VIN ${vehicle.vin}` : ""}</p>
                    </td>
                    <td className="px-4 py-4 text-[#E8ECE8]/80">{vehicle.clients?.full_name ?? "—"}</td>
                    <td className="px-4 py-4 text-[#E8ECE8]/80">{vehicle.year ?? "—"}</td>
                    <td className="px-4 py-4 text-[#E8ECE8]/80">{Number(vehicle.mileage).toLocaleString("fr-FR")} km</td>
                    <td className="px-4 py-4 text-[#E8ECE8]/80">{CARBURANTS.find((c) => c.value === vehicle.fuel_type)?.label ?? vehicle.fuel_type ?? "—"}</td>
                    <td className="px-4 py-4"><span className="rounded-full bg-[#344440] px-3 py-1 text-xs text-[#DFE7E2]">{statusLabel[vehicle.status] ?? vehicle.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filtered.length && <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun véhicule trouvé.</p>}
          </div>
        )}
      </section>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/75 p-4 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="nouveau-vehicule-titre">
          <form onSubmit={addVehicle} className="carte form-pro my-auto w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <header className="form-pro__head">
              <div className="min-w-0">
                <p className="form-pro__eyebrow">Parc · fiche véhicule</p>
                <h2 id="nouveau-vehicule-titre" className="titre-or mt-1 text-2xl font-extrabold">Nouveau véhicule</h2>
                <p className="mt-1 text-sm text-[#A7B7A8]">
                  Fiche technique liée à un client existant — utilisable au POS, en atelier et dans les devis.
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="form-pro__close" aria-label="Fermer">×</button>
            </header>

            <fieldset className="form-section">
              <legend>Client &amp; identification</legend>
              <div className="form-grid">
                <label className="form-field sm:col-span-2">
                  <span>Client *</span>
                  <ComboRecherche
                    required
                    value={form.clientId}
                    ariaLabel="Sélectionner le client"
                    placeholder="Sélectionner le client…"
                    options={clients.map((client) => ({ value: client.id, label: client.full_name }))}
                    onChange={(clientId) => setForm({ ...form, clientId })}
                  />
                </label>

                <label className="form-field">
                  <span>Immatriculation *</span>
                  <input required className="champ" placeholder="12345-A-1" value={form.plate} onChange={(event) => setForm({ ...form, plate: event.target.value.toUpperCase() })} autoComplete="off" />
                </label>
                <label className="form-field">
                  <span>VIN / châssis</span>
                  <input className="champ" maxLength={17} placeholder="17 caractères" value={form.vin} onChange={(event) => setForm({ ...form, vin: event.target.value.toUpperCase() })} autoComplete="off" />
                  <small>Numéro de châssis (17 caractères) — facultatif mais recommandé.</small>
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Catalogue &amp; caractéristiques</legend>
              <div className="form-grid">
                <div className="form-field sm:col-span-2">
                  <span>Marque, modèle, génération, année, motorisation (catalogue) *</span>
                  <SelectionVehicule
                    valeur={selection}
                    surChange={(v) => {
                      setSelection(v);
                      setForm((f) => ({
                        ...f,
                        brand: v.marqueNom.trim(),
                        model: v.modeleNom.trim(),
                        ...(v.annee ? { year: v.annee } : {}),
                        ...(v.energie && CARBURANT_PAR_ENERGIE[v.energie] ? { fuel: CARBURANT_PAR_ENERGIE[v.energie] } : {}),
                      }));
                    }}
                  />
                </div>

                <label className="form-field">
                  <span>Carburant</span>
                  <select className="champ" value={form.fuel} onChange={(event) => setForm({ ...form, fuel: event.target.value })}>
                    <option value="">Non précisé</option>
                    {CARBURANTS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  <span>État</span>
                  <select className="champ" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                    <option value="active">Actif</option>
                    <option value="in_atelier">En atelier</option>
                    <option value="delivered">Livré</option>
                  </select>
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Kilométrage</legend>
              <div className="form-grid">
                <label className="form-field">
                  <span>Kilométrage actuel</span>
                  <input type="number" min="0" className="champ" placeholder="85000" value={form.mileage} onChange={(event) => setForm({ ...form, mileage: event.target.value })} inputMode="numeric" />
                  <small>Relevé à la dernière entrée au garage.</small>
                </label>
              </div>
            </fieldset>

            <footer className="form-pro__foot">
              <p className="form-pro__footnote">* Champs obligatoires — la plaque et le catalogue constructeur sont vérifiés.</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => { if (peutAbandonner(objetModifie(form, FORM_VIDE))) setOpen(false); }} className="btn-sec px-4 py-2 text-sm">Annuler</button>
                <button disabled={saving} type="submit" className="btn-or px-5 py-2 text-sm">
                  {saving ? "Enregistrement…" : "Enregistrer le véhicule"}
                </button>
              </div>
            </footer>
          </form>
        </div>
      )}
    </>
  );
}

/**
 * NEW POS — Service clients.
 * Création réelle (INSERT Supabase), recherche, historique court.
 * Aucune donnée fabriquée : un client créé vient toujours de la base.
 */

import type { Client, Vehicule } from "../types";
import { supabase } from "@/lib/supabase-browser";

type LigneBdd = { id: string; code: string | null; full_name: string; phone: string | null; email: string | null; address: string | null; city: string | null; notes: string | null; balance_due: number | null };

export async function listerClients(recherche = ""): Promise<{ clients: Client[]; erreur: string | null }> {
  if (!supabase) return { clients: [], erreur: "Supabase non configuré." };
  let req = supabase.from("clients").select("id, code, full_name, phone, email, address, city, notes, balance_due").order("full_name").limit(200);
  if (recherche.trim()) {
    const filtre = `%${recherche.trim()}%`;
    req = supabase.from("clients").select("id, code, full_name, phone, email, address, city, notes, balance_due").or(`full_name.ilike.${filtre},phone.ilike.${filtre},code.ilike.${filtre},notes.ilike.${filtre}`).limit(50);
  }
  const { data, error } = await req;
  if (error) return { clients: [], erreur: error.message };
  return {
    clients: (data as LigneBdd[]).map((c) => ({
      id: String(c.id),
      code: c.code,
      nomComplet: String(c.full_name ?? ""),
      telephone: c.phone,
      email: c.email,
      soldeDuCent: Math.round(Number(c.balance_due ?? 0) * 100),
      address: c.address ?? null,
      city: c.city ?? null,
      notes: c.notes ?? null,
    })),
    erreur: null,
  };
}

/** Création : nom/prénom facultatifs, téléphone requis. INSERT contrôlé via RPC serveur si présent, sinon insert direct. */
export async function creerClient(formulaire: {
  nom: string; prenom: string; telephone: string; genre: "particulier" | "professionnel";
  entreprise?: string; email?: string; adresse?: string; ville?: string; whatsapp?: string; notes?: string;
  ice?: string | null; clientType?: "particulier" | "professionnel" | null;
}): Promise<{ client: Client | null; erreur: string | null }> {
  if (!supabase) return { client: null, erreur: "Supabase non configuré." };
  const nomComplet = [formulaire.prenom.trim(), formulaire.nom.trim()].filter(Boolean).join(" ") || formulaire.nom.trim() || null;
  const tel = formulaire.telephone.trim();
  if (!tel || tel.length < 6) return { client: null, erreur: "Téléphone invalide (6 chiffres minimum)." };
  // Nom et prénom facultatifs : un client peut être créé avec seulement son téléphone.
  if (!nomComplet && !tel) return { client: null, erreur: "Téléphone ou nom requis." };

  // establishment_id vient du profil (RLS côté serveur une fois le RPC présent).
  const profilRpc = await supabase.rpc("get_my_profile");
  const establishmentId = profilRpc.data?.[0]?.establishment_id;
  if (!establishmentId) return { client: null, erreur: "Profil/établissement introuvable." };

  const code = `CLI-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  const nomFinale = nomComplet || tel;
  const nomAvecEntreprise = formulaire.genre === "professionnel" && formulaire.entreprise?.trim()
    ? `${formulaire.entreprise.trim()} (${nomFinale})`
    : nomFinale;
  const notesParts: string[] = [];
  if (formulaire.notes) notesParts.push(formulaire.notes.trim());
  if (formulaire.ice) notesParts.push(`ICE: ${formulaire.ice.trim()}`);

  const { data, error } = await supabase
    .from("clients")
    .insert({
      establishment_id: establishmentId,
      code,
      full_name: nomAvecEntreprise,
      phone: tel,
      email: formulaire.email?.trim() || null,
      address: formulaire.adresse?.trim() || null,
      city: formulaire.ville?.trim() || null,
      notes: notesParts.length ? notesParts.join(" | ") : null,
    })
    .select("id, code, full_name, phone, email, address, city, notes, balance_due")
    .single();

  if (error) return { client: null, erreur: `Création refusée : ${error.message}` };
  return {
    client: {
      id: String(data.id), code: code, nomComplet: String(data.full_name), telephone: data.phone ?? null,
      email: data.email ?? null, genre: formulaire.genre, soldeDuCent: 0,
      address: data.address ?? null, city: data.city ?? null, notes: data.notes ?? null,
      ice: formulaire.ice ?? null,
      phoneSecondary: formulaire.whatsapp ?? null,
      clientType: formulaire.clientType ?? null,
    },
    erreur: null,
  };
}

/**
 * Recalcule et synchronise le solde dû d'un client depuis ses ventes réelles
 * non soldées (statut open/partial).
 *
 * SOURCE DE VÉRITÉ UNIQUE : le calcul vit côté SQL dans la fonction
 * `pos_synchroniser_solde_client` (migration
 * 20261221150000_customer_credit_settlement.sql), appelée également par le
 * règlement transactionnel `pos_regler_credits_client`. Le frontend délègue
 * donc au serveur et ne conserve PAS de second calcul concurrent.
 *
 * Repli transitoire : tant que la migration n'est pas appliquée sur la base,
 * la fonction RPC est absente ; on retombe alors sur le calcul depuis `sales`
 * (même règle : somme des restes open/partial) pour ne pas casser les flux
 * existants. Une fois la migration appliquée, le repli n'est plus utilisé.
 */
export async function recalculerSoldeClient(clientId: string): Promise<{ solde: number | null; erreur: string | null }> {
  if (!supabase) return { solde: null, erreur: "Supabase non configuré." };
  if (!clientId) return { solde: null, erreur: "Client introuvable." };
  try {
    // 1) Chemin privilégié : la fonction SQL fait foi (source de vérité unique).
    const { data, error } = await supabase.rpc("pos_synchroniser_solde_client", {
      p_client_id: clientId,
    });
    const rpcAbsente = /function .*pos_synchroniser_solde_client.*not exist|Could not find the function/i.test(
      error?.message ?? "",
    );
    if (!error && data !== null && data !== undefined) {
      return { solde: Math.round(Number(data) * 100) / 100, erreur: null };
    }
    if (!rpcAbsente && error) return { solde: null, erreur: error.message };

    // 2) Repli transitoire (migration non appliquée) : même règle de calcul.
    const { data: ventes, error: eVentes } = await supabase
      .from("sales")
      .select("total, paid_total")
      .eq("client_id", clientId)
      .in("status", ["open", "partial"]);
    if (eVentes) return { solde: null, erreur: eVentes.message };
    const solde = Math.round(
      (ventes ?? []).reduce(
        (s, v) => s + Math.max(0, Number(v.total ?? 0) - Number(v.paid_total ?? 0)),
        0,
      ) * 100,
    ) / 100;
    const { error: majError } = await supabase
      .from("clients")
      .update({ balance_due: solde })
      .eq("id", clientId);
    if (majError) return { solde, erreur: majError.message };
    return { solde, erreur: null };
  } catch (e) {
    return { solde: null, erreur: e instanceof Error ? e.message : "Synchronisation du solde impossible." };
  }
}

export async function listerVehicules(clientId: string): Promise<{ vehicules: Vehicule[]; erreur: string | null }> {
  if (!supabase) return { vehicules: [], erreur: "Supabase non configuré." };
  const { data, error } = await supabase
    .from("vehicles")
    .select("id, client_id, plate, brand, model, year, mileage, vin, fuel_type, version, color, gearbox, vehicle_type, notes")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  if (error) return { vehicules: [], erreur: error.message };
  const typeAutorise = ["voiture", "utilitaire", "camion", "moto", "autre"] as const;
  return {
    vehicules: (data as Record<string, unknown>[]).map((v) => {
      const vehicleType = typeAutorise.includes(v.vehicle_type as (typeof typeAutorise)[number])
        ? (v.vehicle_type as Vehicule["vehicleType"])
        : null;
      return {
        id: String(v.id), clientId: String(v.client_id), plaque: String(v.plate ?? ""),
        marque: String(v.brand ?? ""), modele: String(v.model ?? ""),
        annee: v.year ? Number(v.year) : null,
        kilometrage: v.mileage ? Number(v.mileage) : null,
        vin: (v.vin as string | null) ?? undefined,
        motorisation: (v.fuel_type as string | null) ?? undefined,
        version: (v.version as string | null) ?? null,
        color: (v.color as string | null) ?? null,
        gearbox: (v.gearbox as string | null) ?? null,
        vehicleType,
        observations: (v.notes as string | null) ?? null,
      };
    }),
    erreur: null,
  };
}

/** Ajout véhicule à un client réel (plaque requise côté BDD). */
export async function creerVehicule(f: {
  clientId: string; plaque: string; marque: string; modele: string;
  annee?: number | null; mileage?: number | null; vin?: string | null; fuelType?: string | null;
  version?: string | null; color?: string | null; gearbox?: string | null; vehicleType?: string | null;
  observations?: string | null;
}): Promise<{ vehicule: Vehicule | null; erreur: string | null }> {
  if (!supabase) return { vehicule: null, erreur: "Supabase non configuré." };
  if (!f.clientId) return { vehicule: null, erreur: "Choisissez d'abord le client." };
  const plaque = f.plaque.trim().toUpperCase();
  if (!plaque) return { vehicule: null, erreur: "Immatriculation obligatoire." };
  if (!f.marque.trim() || !f.modele.trim()) return { vehicule: null, erreur: "Marque et modèle obligatoires." };

  const profilRpc = await supabase.rpc("get_my_profile");
  const establishmentId = profilRpc.data?.[0]?.establishment_id;
  if (!establishmentId) return { vehicule: null, erreur: "Profil/établissement introuvable." };

  const typesVehicule = ["voiture", "utilitaire", "camion", "moto", "autre"] as const;
  const vehicleType = typesVehicule.includes(f.vehicleType as (typeof typesVehicule)[number])
    ? (f.vehicleType as (typeof typesVehicule)[number])
    : null;
  const texte = (v?: string | null) => v?.trim() || null;

  const { data, error } = await supabase
    .from("vehicles")
    .insert({
      establishment_id: establishmentId,
      client_id: f.clientId,
      plate: plaque,
      brand: f.marque.trim(),
      model: f.modele.trim(),
      year: f.annee ?? null,
      // mileage est NOT NULL DEFAULT 0 : on omet la colonne si l'employé ne
      // l'a pas saisie pour laisser la valeur par défaut de la base (jamais null).
      ...(f.mileage !== null && f.mileage !== undefined ? { mileage: f.mileage } : {}),
      vin: f.vin?.trim().toUpperCase() || null,
      fuel_type: texte(f.fuelType),
      version: texte(f.version),
      color: texte(f.color),
      gearbox: texte(f.gearbox),
      vehicle_type: vehicleType,
      notes: texte(f.observations),
      status: "active",
    })
    .select("id, client_id, plate, brand, model, year, mileage, vin, fuel_type, version, color, gearbox, vehicle_type, notes")
    .single();
  if (error) return { vehicule: null, erreur: `Création refusée : ${error.message}` };
  return {
    vehicule: {
      id: String(data.id), clientId: String(data.client_id), plaque: String(data.plate),
      marque: String(data.brand), modele: String(data.model),
      annee: data.year ? Number(data.year) : null,
      kilometrage: data.mileage ? Number(data.mileage) : null,
      vin: data.vin ?? undefined,
      motorisation: data.fuel_type ?? undefined,
      version: data.version ?? null,
      color: data.color ?? null,
      gearbox: data.gearbox ?? null,
      vehicleType: data.vehicle_type ?? null,
      observations: data.notes ?? null,
    },
    erreur: null,
  };
}

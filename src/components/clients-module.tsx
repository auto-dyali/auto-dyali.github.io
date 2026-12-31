"use client";

import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { useFermetureEchap } from "@/lib/use-fermeture-echap";
import { supabase } from "@/lib/supabase-browser";
import { formatMad } from "@/lib/catalogue-test";
import { ChampVille } from "@/components/ui/champ-ville";
import { prochaineEcheance } from "@/lib/crm";
import { objetModifie, peutAbandonner } from "@/lib/form-annulation";
import { PaireMarqueModele } from "@/components/selection-vehicule";
import { recalculerSoldeClient } from "@/modules/new-pos/services/customers.service.ts";
import { afMAD } from "@/modules/new-pos/core/money.ts";
import { listerCreditsClient, type CreditsClient } from "@/modules/new-pos/services/customer-credit-settlement.service.ts";
import { ReglementCreditsModal } from "@/modules/new-pos/components/reglement-credits-modal";
import { FicheVehiculeModal } from "@/components/fiche-vehicule-modal";
import {
  TYPES_CLIENT,
  LIBELLE_TYPE_CLIENT,
  decoderNotes,
  encoderNotes,
  genererCodeClient,
  metaClient,
  normaliserTelephone,
  suffixeCode,
  validerClient,
  type TypeClient,
} from "@/lib/contact-form";
import { CartesMobileDataTable, type ColonneDataTable } from "@/components/data-table";

/**
 * Clients — fiche complète (§5 du cahier des charges).
 * - Liste réelle avec solde (balance_due) et nombre de véhicules.
 * - Fiche détaillée : véhicules, ventes (dont reste dû), interventions.
 * - Encaissement du crédit client (paiement tracé dans payments).
 * - Type de client, segmentation, détection doublons.
 */

type Client = {
  id: string;
  code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  client_type?: TypeClient;
  balance_due: number;
  vehicles: { id: string; label: string }[] | null;
  segment: "nouveau" | "regulier" | "fidele" | "inactif";
  prochaineEcheance: string | null;
  notes?: string | null;
  address?: string | null;
  city?: string | null;
};

type FormClient = {
  code: string;
  fullName: string;
  phone: string;
  email: string;
  clientType: TypeClient;
  ice: string;
  rc: string;
  address: string;
  city: string;
  notes: string;
  plaque: string;
  marque: string;
  modele: string;
  annee: string;
  kilometrage: string;
};

const FORM_CLIENT_VIDE: FormClient = {
  code: "",
  fullName: "",
  phone: "",
  email: "",
  clientType: "particulier",
  ice: "",
  rc: "",
  address: "",
  city: "",
  notes: "",
  plaque: "",
  marque: "",
  modele: "",
  annee: "",
  kilometrage: "",
};

/** Type réel d'un client : métadonnées récentes, sinon colonne historique. */
function typeClientDe(client: Client): TypeClient {
  const meta = decoderNotes(client.notes).meta;
  const brut = (meta.type ?? client.client_type ?? "particulier") as TypeClient;
  return TYPES_CLIENT.some((t) => t.valeur === brut) ? brut : "particulier";
}

function metaClientDe(client: Client): Record<string, string> {
  return decoderNotes(client.notes).meta;
}

/** Libellés lisibles des segments client (tableau desktop ET cartes mobile). */
const SEGMENTS_CLIENT_LABELS: Record<"nouveau" | "regulier" | "fidele" | "inactif", string> = {
  nouveau: "Nouveau",
  regulier: "Régulier",
  fidele: "Fidèle",
  inactif: "Inactif",
};

type VehiculeClient = { id: string; plate: string; brand: string; model: string; year: number | null };

type LigneVenteClient = {
  sale_id: string;
  label: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
  discount: number;
};

type VenteClient = {
  id: string;
  reference: string;
  status: string;
  total: number;
  paid_total: number;
  created_at: string;
  items: LigneVenteClient[];
};

type InterventionClient = {
  id: string;
  reference: string;
  status: string;
  created_at: string;
  diagnosis: string | null;
};

type DoublonClient = {
  id: string;
  code: string | null;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  balance_due: number | null;
};

const STATUTS_INTERVENTION: Record<string, string> = {
  pending: "À faire",
  in_progress: "En cours",
  waiting_parts: "Pièces en attente",
  done: "Terminé",
  delivered: "Livré",
  cancelled: "Annulé",
};

export function ClientsModule() {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  useFermetureEchap(formOpen, () => setFormOpen(false));
  const [saving, setSaving] = useState(false);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [form, setForm] = useState<FormClient>(FORM_CLIENT_VIDE);
  const [recherche, setRecherche] = useState("");

  // Fiche ouverte
  const [selection, setSelection] = useState<Client | null>(null);
  const [vehicules, setVehicules] = useState<VehiculeClient[]>([]);
  const [ventes, setVentes] = useState<VenteClient[]>([]);
  const [interventions, setInterventions] = useState<InterventionClient[]>([]);
  const [chargementFiche, setChargementFiche] = useState(false);
  const [encaissement, setEncaissement] = useState(false);
  const [montantRecu, setMontantRecu] = useState("");

  // ---- Tableau dépliable par client (flotte + règlement) ----
  const [clientDeplie, setClientDeplie] = useState<string | null>(null);
  const [creditsParClient, setCreditsParClient] = useState<Record<string, CreditsClient>>({});
  const [chargementCredits, setChargementCredits] = useState<string | null>(null);
  const [agregatsParClient, setAgregatsParClient] = useState<Record<string, { totalVentesCent: number; totalPayeCent: number }>>({});
  const [reglementClient, setReglementClient] = useState<Client | null>(null);
  const [ficheVehicule, setFicheVehicule] = useState<{ clientId: string; clientNom: string; vehiculeId: string } | null>(null);
  // IDs de clients trouvés par la recherche élargie (plaque, réf. vente, n° intervention).
  const [idsCorrespondants, setIdsCorrespondants] = useState<Set<string> | null>(null);

  async function loadClients() {
    if (!supabase) {
      setError("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await supabase
      .from("clients")
      .select("id, code, full_name, phone, email, balance_due, address, city, notes, vehicles(id)")
      .order("full_name");
    if (queryError) setError(queryError.message);
    else setClients((data ?? []) as Client[]);
    setLoading(false);
    void chargerAgregats();
  }

  /**
   * Agrégats de ventes par client (total ventes, total encaissé) pour la ligne
   * principale du tableau. Une seule requête `sales`, agrégée en mémoire.
   */
  async function chargerAgregats() {
    if (!supabase) return;
    const { data, error } = await supabase
      .from("sales")
      .select("client_id, total, paid_total")
      .not("client_id", "is", null)
      .limit(20000);
    if (error || !data) return;
    const acc: Record<string, { totalVentesCent: number; totalPayeCent: number }> = {};
    for (const s of data as { client_id: string; total: number; paid_total: number }[]) {
      const cur = acc[s.client_id] ?? { totalVentesCent: 0, totalPayeCent: 0 };
      cur.totalVentesCent += Math.round(Number(s.total) * 100);
      cur.totalPayeCent += Math.round(Number(s.paid_total) * 100);
      acc[s.client_id] = cur;
    }
    setAgregatsParClient(acc);
  }

  /** Déplie/replie la ligne d'un client et charge (une fois) ses crédits. */
  async function basculerDepliage(client: Client) {
    if (clientDeplie === client.id) {
      setClientDeplie(null);
      return;
    }
    setClientDeplie(client.id);
    if (!creditsParClient[client.id]) {
      setChargementCredits(client.id);
      const { credits } = await listerCreditsClient(client.id);
      if (credits) setCreditsParClient((p) => ({ ...p, [client.id]: credits }));
      setChargementCredits(null);
    }
  }

  async function rechargerCreditsClient(clientId: string) {
    if (!supabase) return;
    setChargementCredits(clientId);
    const { credits } = await listerCreditsClient(clientId);
    if (credits) setCreditsParClient((p) => ({ ...p, [clientId]: credits }));
    setChargementCredits(null);
    await loadClients();
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadClients(), 0);
    return () => window.clearTimeout(timer);
    // Rechargement initial unique.
  }, []);

  // Recherche globale du bandeau : /tableau-de-bord/clients?q=...
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search).get("q");
      if (q) setRecherche(q);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const clientsFiltres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => {
      // Recherche élargie serveur (plaque, réf. vente, n° intervention) : si des
      // correspondances ont été trouvées, on met en avant ces clients.
      if (idsCorrespondants && idsCorrespondants.has(c.id)) return true;
      const meta = metaClientDe(c);
      return (
        c.full_name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.phone ?? "").includes(q) ||
        (c.email ?? "").toLowerCase().includes(q) ||
        (c.address ?? "").toLowerCase().includes(q) ||
        (c.city ?? "").toLowerCase().includes(q) ||
        (meta.ice ?? "").includes(q) ||
        (c.vehicles ?? []).some((v) => (v.label ?? "").toLowerCase().includes(q))
      );
    });
  }, [clients, recherche, idsCorrespondants]);

  // Recherche élargie : immatriculation, référence de vente, numéro d'intervention.
  useEffect(() => {
    const q = recherche.trim();
    let annule = false;
    const timer = window.setTimeout(async () => {
      if (q.length < 2) { setIdsCorrespondants(null); return; }
      if (!supabase) return;
      const filtre = `%${q}%`;
      const [veh, ventes, inters] = await Promise.all([
        supabase.from("vehicles").select("client_id").ilike("plate", filtre).limit(50),
        supabase.from("sales").select("client_id").ilike("reference", filtre).limit(50),
        supabase.from("interventions").select("client_id").ilike("reference_code", filtre).limit(50),
      ]);
      if (annule) return;
      const ids = new Set<string>();
      for (const r of (veh.data ?? []) as { client_id: string | null }[]) if (r.client_id) ids.add(r.client_id);
      for (const r of (ventes.data ?? []) as { client_id: string | null }[]) if (r.client_id) ids.add(r.client_id);
      for (const r of (inters.data ?? []) as { client_id: string | null }[]) if (r.client_id) ids.add(r.client_id);
      setIdsCorrespondants(ids);
    }, 250);
    return () => { annule = true; window.clearTimeout(timer); };
  }, [recherche]);

  const totalCreances = clients.reduce((s, c) => s + Number(c.balance_due ?? 0), 0);

  /* ---------------------------------------------------------------
   * Fiche détaillée
   * --------------------------------------------------------------- */
  async function ouvrirFiche(client: Client) {
    if (!supabase) return;
    setSelection(client);
    setChargementFiche(true);
    setVehicules([]);
    setVentes([]);
    setInterventions([]);
    // Calculer le segment client basé sur la dernière intervention
    const [vehReq, ventesReq, interReq] = await Promise.all([
      supabase.from("vehicles").select("id, plate, brand, model, year").eq("client_id", client.id).order("brand"),
      supabase.from("sales").select("id, reference, status, total, paid_total, created_at").eq("client_id", client.id).order("created_at", { ascending: false }),
      supabase.from("work_orders").select("id, reference, status, created_at, diagnosis").eq("client_id", client.id).order("created_at", { ascending: false }).limit(20),
    ]);
    if (!vehReq.error) setVehicules((vehReq.data ?? []) as VehiculeClient[]);
    if (!ventesReq.error) {
      const ventesRows = (ventesReq.data ?? []) as Omit<VenteClient, "items">[];
      const lignesParVente = new Map<string, LigneVenteClient[]>();
      if (ventesRows.length > 0) {
        const { data: itemsData, error: itemsError } = await supabase
          .from("sale_items")
          .select("sale_id, label, quantity, unit_price, tax_rate, discount")
          .in("sale_id", ventesRows.map((v) => v.id));
        if (!itemsError) {
          for (const item of (itemsData ?? []) as LigneVenteClient[]) {
            const lignes = lignesParVente.get(item.sale_id) ?? [];
            lignes.push(item);
            lignesParVente.set(item.sale_id, lignes);
          }
        }
      }
      setVentes(ventesRows.map((v) => ({ ...v, items: lignesParVente.get(v.id) ?? [] })));
    }
    if (!interReq.error) {
      setInterventions((interReq.data ?? []) as InterventionClient[]);
      // Déterminer le segment et la prochaine échéance basés sur la dernière intervention
      const derniereInter = (interReq.data ?? []).at(0);
      const seg = derniereInter ? calculerSegment(derniereInter.created_at) : "inactif";
      const prossEch = derniereInter ? prochaineEcheance(derniereInter.created_at, null, null) : null;
      // Mise à jour du segment et de la prochaine échéance dans la sélection
      const current = selection ?? { id: "", code: "", full_name: "", phone: null, email: null, client_type: "particulier", balance_due: 0, vehicles: [], segment: "inactif", prochaineEcheance: null };
      setSelection({ ...current, segment: seg, prochaineEcheance: prossEch } as Client);
    }
    setChargementFiche(false);
  }

  async function encaisserSolde() {
    if (!supabase || !selection) return;
    if (saving) return; // anti double-soumission
    const montant = Number(montantRecu) || 0;
    if (montant <= 0) { setError("Saisissez le montant encaissé."); return; }
    if (montant > Number(selection.balance_due) + 0.001) {
      setError(`Montant supérieur au solde dû (${formatMad(Number(selection.balance_due))}).`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = profileRows?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const { data: sessionData } = await supabase.auth.getSession();

      // Paiement de crédit : vente la plus ancienne non soldée du client
      const { data: ventesDu } = await supabase
        .from("sales")
        .select("id, total, paid_total")
        .eq("client_id", selection.id)
        .in("status", ["open", "partial"])
        .order("created_at");

      const venteCible = (ventesDu ?? []).find(
        (v) => Number(v.total) - Number(v.paid_total) > 0.001,
      );
      if (!venteCible) throw new Error("Aucune vente à crédit trouvée pour ce client.");

      const { error: payError } = await supabase.from("payments").insert({
        establishment_id: establishmentId,
        sale_id: venteCible.id,
        method: "cash",
        amount: montant,
        received_by: sessionData.session?.user.id ?? null,
      });
      if (payError) throw new Error(payError.message);

      const nouveauPaye = Number(venteCible.paid_total) + montant;
      const resteVente = Number(venteCible.total) - nouveauPaye;
      const { error: majError } = await supabase
        .from("sales")
        .update({
          paid_total: nouveauPaye,
          status: resteVente <= 0.001 ? "paid" : "partial",
        })
        .eq("id", venteCible.id);
      if (majError) throw new Error(majError.message);

      // Solde client resynchronisé depuis les ventes réellement non soldées.
      const { solde, erreur: soldeErreur } = await recalculerSoldeClient(selection.id);
      if (soldeErreur) throw new Error(soldeErreur);
      const nouveauSolde = solde ?? 0;

      setNotice(`Encaissement de ${formatMad(montant)} pour ${selection.full_name} — reste ${formatMad(nouveauSolde)}.`);
      setEncaissement(false);
      setMontantRecu("");
      await loadClients();
      const majSelection = { ...selection, balance_due: nouveauSolde };
      setSelection(majSelection);
      await ouvrirFiche(majSelection);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Encaissement impossible.");
    } finally {
      setSaving(false);
    }
  }

  /* ---------------------------------------------------------------
   * Calcul de la segmentation client
   * - Nouveau: création récente (dans les 3 derniers mois)
   * - Régulier: visite dans les 6 derniers mois
   * - Fidèle: plusieurs interventions ou gros chiffre d'affaires
   * - Inactif: pas de visite depuis plus de 6 mois
   * --------------------------------------------------------------- */
  function calculerSegment(derniereInterventionIso: string | null): "nouveau" | "regulier" | "fidele" | "inactif" {
    if (!derniereInterventionIso) {
      // Pas d'intervention : on considère "nouveau" si le client est récent, sinon "inactif"
      // On utilisera la date de création depuis la base pour déterminer
      return "inactif";
    }
    const dateInt = new Date(derniereInterventionIso);
    const maintenant = new Date();
    const diffMois = (maintenant.getFullYear() - dateInt.getFullYear()) * 12 + (maintenant.getMonth() - dateInt.getMonth());

    if (diffMois <= 3) return "nouveau";
    if (diffMois <= 6) return "regulier";
    if (diffMois <= 12) return "fidele";
    return "inactif";
  }
  /* ---------------------------------------------------------------
   * Détection de doublons — uniquement sur des colonnes garanties
   * (nom, téléphone, email). Aucune colonne optionnelle ici : une
   * requête sur une colonne absente ferait échouer la création.
   * --------------------------------------------------------------- */
  async function verifierDoublonsClient(
    fullName: string,
    phone: string | null,
    email: string | null,
    excludeId: string | null = null,
  ) {
    if (!supabase) return { doublons: [] as DoublonClient[], erreur: null as string | null };

    const nom = fullName.trim().replace(/[,%()]/g, " ").trim();
    const tel = normaliserTelephone(phone);
    const mail = (email ?? "").trim().toLowerCase();

    const filtres: string[] = [];
    if (nom) filtres.push(`full_name.ilike.%${nom}%`);
    if (tel) filtres.push(`phone.eq.${tel}`);
    if (mail) filtres.push(`email.eq.${mail}`);
    if (!filtres.length) return { doublons: [] as DoublonClient[], erreur: null as string | null };

    const { data, error } = await supabase
      .from("clients")
      .select("id, code, full_name, phone, email, balance_due")
      .or(filtres.join(","))
      .limit(20);

    if (error) return { doublons: [] as DoublonClient[], erreur: error.message };

    const doublons = ((data ?? []) as DoublonClient[]).filter((c) => c.id !== excludeId);
    return { doublons, erreur: null as string | null };
  }

  function ouvrirFormulaire() {
    setForm({ ...FORM_CLIENT_VIDE, code: genererCodeClient(clients.map((c) => c.code)) });
    setErreurs([]);
    setError(null);
    setNotice(null);
    setFormOpen(true);
  }

  async function createClient(event: FormEvent) {
    event.preventDefault();
    if (saving) return; // anti double-soumission (Entrée)
    if (!supabase) return;

    const validation = validerClient(form);
    setErreurs(validation);
    if (validation.length > 0) return;

    setSaving(true);
    setError(null);
    try {
      const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
      const establishmentId = profileRows?.[0]?.establishment_id;
      if (profileError || !establishmentId) throw new Error("Impossible de retrouver l’établissement du Manager.");

      const { doublons, erreur } = await verifierDoublonsClient(form.fullName, form.phone, form.email);
      if (erreur) throw new Error(erreur);
      if (doublons.length > 0) {
        setNotice(`⚠ ${doublons.length} fiche(s) similaire(s) trouvée(s). Ouvrez la fiche existante pour éviter un doublon.`);
        setFormOpen(false);
        const raw = doublons[0];
        setSelection({
          id: raw.id,
          code: raw.code || "",
          full_name: raw.full_name || "",
          phone: raw.phone || null,
          email: raw.email || null,
          balance_due: Number(raw.balance_due ?? 0),
          vehicles: [],
          segment: "nouveau",
          prochaineEcheance: null,
        });
        setSaving(false);
        return;
      }

      const base = {
        establishment_id: establishmentId,
        code: form.code.trim().toUpperCase(),
        full_name: form.fullName.trim(),
        phone: normaliserTelephone(form.phone) || null,
        email: form.email.trim().toLowerCase() || null,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        notes: encoderNotes(metaClient(form), form.notes),
      };

      // Insertion volontairement sans « return=representation » : si la
      // politique RLS autorise l'écriture mais pas la relecture immédiate,
      // la fiche ne doit pas être considérée comme en échec (et dupliquée).
      let codeFinal = base.code;
      let insertion = await supabase.from("clients").insert({ ...base, code: codeFinal });
      if (insertion.error && /duplicate|unique|23505/i.test(insertion.error.message)) {
        codeFinal = `${base.code}-${suffixeCode()}`;
        insertion = await supabase.from("clients").insert({ ...base, code: codeFinal });
      }
      if (insertion.error) throw new Error(insertion.error.message);

      // Véhicule optionnel : créé seulement si l'utilisateur a saisi une plaque.
      let avertissementVehicule = "";
      if (form.plaque.trim()) {
        if (!form.marque.trim() || !form.modele.trim()) {
          avertissementVehicule = " Client créé, mais véhicule non ajouté : marque et modèle sont obligatoires.";
        } else {
          const { data: clientCree } = await supabase
            .from("clients")
            .select("id")
            .eq("code", codeFinal)
            .maybeSingle();
          const clientId = clientCree?.id as string | undefined;
          if (!clientId) {
            avertissementVehicule = " Client créé, mais véhicule non ajouté : fiche introuvable après création.";
          } else {
            const { error: vehError } = await supabase.from("vehicles").insert({
              establishment_id: establishmentId,
              client_id: clientId,
              plate: form.plaque.trim().toUpperCase(),
              brand: form.marque.trim(),
              model: form.modele.trim(),
              year: form.annee ? Number(form.annee) : null,
              mileage: form.kilometrage ? Number(form.kilometrage) : 0,
              status: "active",
            });
            if (vehError) avertissementVehicule = ` Client créé, mais véhicule non ajouté : ${vehError.message}`;
          }
        }
      }

      setNotice(`Client « ${form.fullName.trim()} » créé.${avertissementVehicule}`);
      setForm(FORM_CLIENT_VIDE);
      setErreurs([]);
      setFormOpen(false);
      await loadClients();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Création impossible.");
    } finally {
      setSaving(false);
    }
  }

  /* ----- Vue smartphone : cartes clients (mêmes données que le tableau) --- */
  const cartesClients: ColonneDataTable<Client>[] = [
    { cle: "nom", libelle: "Client", cartePrimaire: true, render: (c) => <span className="font-semibold text-[#E8ECE8]">{c.full_name}</span> },
    { cle: "code", libelle: "Code", cartePrimaire: true, render: (c) => (c.phone ? `${c.code} · ${c.phone}` : c.code) },
    { cle: "type", libelle: "Type", render: (c) => LIBELLE_TYPE_CLIENT[typeClientDe(c)] },
    { cle: "segment", libelle: "Segment", render: (c) => SEGMENTS_CLIENT_LABELS[c.segment ?? "nouveau"] },
    { cle: "vehicules", libelle: "Véhicules", numerique: true, render: (c) => String(c.vehicles?.length ?? 0) },
    {
      cle: "totalVentes",
      libelle: "Total ventes",
      numerique: true,
      render: (c) => {
        const a = agregatsParClient[c.id];
        return a ? formatMad(a.totalVentesCent / 100) : "—";
      },
    },
    {
      cle: "totalPaye",
      libelle: "Total payé",
      numerique: true,
      render: (c) => {
        const a = agregatsParClient[c.id];
        return a ? formatMad(a.totalPayeCent / 100) : "—";
      },
    },
    {
      cle: "credit",
      libelle: "Crédit restant",
      numerique: true,
      render: (c) => {
        const s = Number(c.balance_due ?? 0);
        return <span className={`font-bold ${s > 0.001 ? "text-[#D6B66F]" : "text-[#5D9E7F]"}`}>{formatMad(s)}</span>;
      },
    },
    { cle: "ice", libelle: "ICE", render: (c) => metaClientDe(c).ice || "—" },
  ];

  /** Actions client — même logique métier que la colonne « Action » desktop. */
  function actionsClient(c: Client) {
    const solde = Number(c.balance_due ?? 0);
    const deplie = clientDeplie === c.id;
    return (
      <>
        <button
          type="button"
          onClick={() => void basculerDepliage(c)}
          aria-expanded={deplie}
          className="btn-sec min-h-10 px-3 py-1.5 text-xs"
        >
          {deplie ? "Masquer la flotte" : `Flotte (${c.vehicles?.length ?? 0})`}
        </button>
        <button type="button" onClick={() => void ouvrirFiche(c)} className="btn-sec min-h-10 px-3 py-1.5 text-xs">
          Fiche client
        </button>
        {solde > 0.001 && (
          <button type="button" onClick={() => setReglementClient(c)} className="btn-or min-h-10 px-3 py-1.5 text-xs">
            Règlement global
          </button>
        )}
      </>
    );
  }

  /** Détail flotte dépliable dans la carte mobile (équivalent de la ligne
   *  dépliable desktop) — mêmes états de chargement et callbacks. */
  function renduExtraFlotte(c: Client) {
    if (clientDeplie !== c.id) return null;
    if (chargementCredits === c.id && !creditsParClient[c.id]) {
      return <p className="py-2 text-center text-sm text-[#A7B7A8]">Chargement de la flotte…</p>;
    }
    return (
      <SousTableauFlotte
        client={c}
        credits={creditsParClient[c.id] ?? null}
        onOuvrirFicheVehicule={(vehiculeId) => setFicheVehicule({ clientId: c.id, clientNom: c.full_name, vehiculeId })}
        onRegler={() => setReglementClient(c)}
        onReglerVehicule={() => setReglementClient(c)}
      />
    );
  }

  return (
    <section className="space-y-6">
      {/* KPI réels */}
      <div className="grid gap-4 sm:grid-cols-3">
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Clients</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : clients.length}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Créances clients (solde dû)</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : formatMad(totalCreances)}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Avec véhicule suivi</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">
            {loading ? "…" : clients.filter((c) => (c.vehicles?.length ?? 0) > 0).length}
          </p>
        </article>
      </div>

      {notice && <p role="status" className="rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{error}</p>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">CRM garage</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Clients</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">Fiches complètes : véhicules, ventes, interventions et crédit.</p>
        </div>
        <button type="button" onClick={ouvrirFormulaire} className="btn-or px-5 py-2.5 text-sm">
          + Nouveau client
        </button>
      </div>

      <section className="carte overflow-hidden">
        <div className="border-b border-[#8FB59B]/10 p-4">
          <input
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher : matricule, société, téléphone, immatriculation, réf. vente, n° intervention…"
            className="champ min-h-11 w-full"
            aria-label="Rechercher un client"
          />
          <p className="mt-2 text-[11px] text-[#A7B7A8]">
            Cliquez sur le <strong className="text-[#DFE7E2]">nom du client</strong> pour déplier sa flotte et régler un, plusieurs ou tous les véhicules.
          </p>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-[#A7B7A8]">Chargement des clients…</p>
        ) : (
          <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-4 py-3">Client / société</th>
                  <th className="px-4 py-3">Téléphone</th>
                  <th className="px-4 py-3 text-right">Véhicules</th>
                  <th className="px-4 py-3 text-right">Total ventes</th>
                  <th className="px-4 py-3 text-right">Total payé</th>
                  <th className="px-4 py-3 text-right">Crédit restant</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {clientsFiltres.map((c) => {
                  const solde = Number(c.balance_due ?? 0);
                  const type = typeClientDe(c);
                  const meta = metaClientDe(c);
                  const deplie = clientDeplie === c.id;
                  const credits = creditsParClient[c.id];
                  const agregats = agregatsParClient[c.id];
                  const nbVehicules = c.vehicles?.length ?? 0;
                  return (
                    <Fragment key={c.id}>
                      <tr className={deplie ? "bg-[#344440]/30" : undefined}>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void basculerDepliage(c)}
                            aria-expanded={deplie}
                            className="flex items-center gap-2 text-left"
                          >
                            <span aria-hidden className={`text-[#8FB59B] transition-transform ${deplie ? "rotate-90" : ""}`}>▶</span>
                            <span>
                              <span className="block font-semibold text-[#E8ECE8] underline-offset-2 hover:underline">{c.full_name}</span>
                              <span className="block text-[11px] text-[#A7B7A8]">{c.code}</span>
                            </span>
                          </button>
                          <p className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="badge-pro">{LIBELLE_TYPE_CLIENT[type]}</span>
                            <span className={`badge-pro ${c.segment === "inactif" ? "badge-pro--muted" : "badge-pro--vert"}`}>
                              {SEGMENTS_CLIENT_LABELS[c.segment ?? "nouveau"]}
                            </span>
                            {solde > 0.001 && (
                              <span className="badge-pro" style={{ borderColor: "rgba(214,182,111,.45)", color: "#F2D58A", background: "rgba(214,182,111,.12)" }}>
                                Crédit
                              </span>
                            )}
                            {meta.ice && <span className="text-[10px] text-[#8FB59B]">ICE {meta.ice}</span>}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[#A7B7A8]">{c.phone ?? "—"}</td>
                        <td className="px-4 py-3 text-right text-[#DFE7E2]">{nbVehicules}</td>
                        <td className="px-4 py-3 text-right text-[#DFE7E2]">{agregats ? formatMad(agregats.totalVentesCent / 100) : "—"}</td>
                        <td className="px-4 py-3 text-right text-[#7FBF9E]">{agregats ? formatMad(agregats.totalPayeCent / 100) : "—"}</td>
                        <td className={`px-4 py-3 text-right font-bold ${solde > 0.001 ? "text-[#D6B66F]" : "text-[#5D9E7F]"}`}>
                          {formatMad(solde)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            {solde > 0.001 && (
                              <button type="button" onClick={() => setReglementClient(c)} className="btn-or min-h-10 px-3 py-1.5 text-xs">
                                Règlement global
                              </button>
                            )}
                            <button type="button" onClick={() => void ouvrirFiche(c)} className="btn-sec min-h-10 px-3 py-1.5 text-xs">
                              Fiche client
                            </button>
                          </div>
                        </td>
                      </tr>
                      {deplie && (
                        <tr>
                          <td colSpan={7} className="bg-[#2C3735]/60 px-4 py-3">
                            {chargementCredits === c.id && !credits ? (
                              <p className="py-4 text-center text-sm text-[#A7B7A8]">Chargement de la flotte…</p>
                            ) : (
                              <SousTableauFlotte
                                client={c}
                                credits={credits ?? null}
                                onOuvrirFicheVehicule={(vehiculeId) => setFicheVehicule({ clientId: c.id, clientNom: c.full_name, vehiculeId })}
                                onRegler={() => setReglementClient(c)}
                                onReglerVehicule={() => setReglementClient(c)}
                              />
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {!clientsFiltres.length && (
              <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun client ne correspond — créez-le avec « + Nouveau client ».</p>
            )}
          </div>
          <CartesMobileDataTable
            colonnes={cartesClients}
            lignes={clientsFiltres}
            vide={{ titre: "Aucun client ne correspond", détail: "Créez-le avec « + Nouveau client »." }}
            actions={actionsClient}
            renduExtra={renduExtraFlotte}
          />
          </>
        )}
      </section>

      {/* Modale de règlement (moteur partagé Gestion Clients / POS) */}
      {reglementClient && (
        <ReglementCreditsModal
          clientId={reglementClient.id}
          clientNom={reglementClient.full_name}
          onClose={() => setReglementClient(null)}
          onReglé={() => { void rechargerCreditsClient(reglementClient.id); void chargerAgregats(); }}
        />
      )}

      {/* Fiche détaillée par véhicule */}
      {ficheVehicule && (
        <FicheVehiculeModal
          clientId={ficheVehicule.clientId}
          clientNom={ficheVehicule.clientNom}
          vehiculeId={ficheVehicule.vehiculeId}
          onClose={() => setFicheVehicule(null)}
          onRegler={() => {
            const cl = clients.find((x) => x.id === ficheVehicule.clientId) ?? null;
            setFicheVehicule(null);
            if (cl) setReglementClient(cl);
          }}
        />
      )}

      {/* ------------------------------------------------------------- */}
      {/* Fiche client                                                   */}
      {/* ------------------------------------------------------------- */}
      {selection && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-5">
          <div className="carte my-4 w-full max-w-4xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Fiche client</p>
                <h2 className="titre-or mt-1 text-xl font-extrabold">{selection.full_name}</h2>
                <p className="mt-1 text-sm text-[#A7B7A8]">
                  {selection.code} · {selection.phone ?? "téléphone non renseigné"}
                  {selection.email ? ` · ${selection.email}` : ""}
                </p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="badge-pro">{LIBELLE_TYPE_CLIENT[typeClientDe(selection)]}</span>
                  {metaClientDe(selection).ice && <span className="badge-pro badge-pro--vert">ICE {metaClientDe(selection).ice}</span>}
                  {(selection.address || selection.city) && (
                    <span className="text-[#A7B7A8]">{[selection.address, selection.city].filter(Boolean).join(", ")}</span>
                  )}
                </p>
                {selection.phone && (
                  <a
                    href={`https://wa.me/${selection.phone.replace(/\D/g, "").replace(/^0/, "212")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block rounded-lg border border-[#8DA298]/40 px-3 py-1.5 text-xs text-[#8DA298]"
                  >
                    Ouvrir WhatsApp (conversation réelle)
                  </a>
                )}
              </div>
              <button type="button" onClick={() => setSelection(null)} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
            </div>

            {/* Solde */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#8FB59B]/20 bg-[#344440]/40 p-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Solde client</p>
                <p className={`titre-or mt-1 text-2xl font-extrabold ${Number(selection.balance_due) > 0.001 ? "text-[#8FB59B]" : "text-[#5D9E7F]"}`}>
                  {formatMad(Number(selection.balance_due ?? 0))}
                </p>
              </div>
              {Number(selection.balance_due) > 0.001 && (
                <button type="button" onClick={() => { setEncaissement(true); setMontantRecu(String(Number(selection.balance_due).toFixed(2))); setError(null); }} className="btn-or px-4 py-2 text-sm">
                  Encaisser le crédit
                </button>
              )}
            </div>

            {encaissement && (
              <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-[#5D9E7F]/30 bg-[#5D9E7F]/10 p-4">
                <label className="text-xs text-[#A7B7A8]">
                  Montant reçu (MAD)
                  <input type="number" min="0.01" step="0.01" className="champ mt-1 min-h-10 w-40" value={montantRecu} onChange={(e) => setMontantRecu(e.target.value)} />
                </label>
                <button type="button" onClick={() => void encaisserSolde()} disabled={saving} className="btn-or px-4 py-2 text-sm disabled:opacity-40">
                  {saving ? "Enregistrement…" : "Valider l’encaissement"}
                </button>
                <button type="button" onClick={() => { if (peutAbandonner(montantRecu !== "")) setEncaissement(false); }} className="px-3 py-2 text-sm text-[#A7B7A8]">Annuler</button>
                <p className="w-full text-[11px] text-[#A7B7A8]">
                  Le paiement est enregistré sur la vente à crédit la plus ancienne et le solde est recalculé.
                </p>
              </div>
            )}

            {chargementFiche ? (
              <p className="py-8 text-center text-sm text-[#A7B7A8]">Chargement de la fiche…</p>
            ) : (
              <div className="mt-5 grid gap-5 lg:grid-cols-3">
                {/* Alertes entretien */}
                <section>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Rappels entretien</p>
                  <div className="alert-box">
                    {selection.prochaineEcheance ? (
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#D6B66F]/20 flex items-center justify-center shrink-0">
                          <svg className="w-4 h-4 text-[#D6B66F]" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                            <path d="M12 2v2M12 22v2M4.93 4.93l2.83 2.83a1 1 0 0 1 0 1.41l-2.83 2.83a1 1 0 1 1-1.41-1.41L12 9l2.66 1.33a2 2 0 0 1 1.42 1.77l-2.59 2.85a1 1 0 0 1-1.06 0l-2.71-2.7a2 2 0 0 1 0-2.98 2.2 2 0 0 0-2.79-.04m5.66 0a1 1 0 1 1 0 2h-.01M12 14l-1.41-1.41m-5.66 0a1 1 0 1 1 0-2h.01M12 14l1.41-1.41m5.66 0a1 1 0 1 1 0 2h-.01"/>
                          </svg>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] uppercase tracking-[0.15em] text-[#D6B66F] mb-1">Prochaine échéance</p>
                          <p className="text-[12px] font-medium text-[#E8ECE8]">{new Date(selection.prochaineEcheance).toLocaleDateString("fr-FR")}</p>
                          <p className="text-[10px] text-[#A7B7A8]">{selection.prochaineEcheance ? `3 mois après ${selection.full_name === "" ? "la dernière intervention" : ""}` : ""}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-[#7FBF9E]">
                        <p className="text-[10px] uppercase tracking-[0.15em] text-[#7FBF9E]">Pas d&apos;échéance</p>
                        <p className="text-[12px] text-[#E8ECE8]">Aucune intervention récente pour calculer la prochaine échéance.</p>
                      </div>
                    )}
                  </div>
                </section>

                {/* Véhicules */}
                <section>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Véhicules ({vehicules.length})</p>
                  <ul className="mt-2 space-y-2">
                    {vehicules.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#344440]/50 px-3 py-2 text-sm">
                        <span className="text-[#E8ECE8]">{v.brand} {v.model}</span>
                        <span className="font-mono text-xs text-[#DFE7E2]">{v.plate}</span>
                      </li>
                    ))}
                    {!vehicules.length && <li className="text-xs text-[#A7B7A8]">Aucun véhicule.</li>}
                  </ul>
                </section>

                {/* Ventes */}
                <section>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Ventes &amp; crédits ({ventes.length})</p>
                  <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto pr-1">
                    {ventes.map((v) => {
                      const reste = Math.max(0, Number(v.total) - Number(v.paid_total));
                      const estCredit = ["open", "partial"].includes(v.status) && reste > 0.001;
                      return (
                        <li
                          key={v.id}
                          className={`rounded-lg border px-3 py-2 text-sm ${
                            estCredit
                              ? "border-[#D6B66F]/30 bg-[#344440]/70"
                              : "border-transparent bg-[#344440]/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#DFE7E2]">{v.reference}</span>
                            <span className="flex items-center gap-1.5">
                              {estCredit && (
                                <span className="rounded-full border border-[#D6B66F]/40 bg-[#D6B66F]/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#D6B66F]">
                                  Crédit
                                </span>
                              )}
                              <span className="text-xs font-bold text-[#E8ECE8]">{formatMad(Number(v.total))}</span>
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#A7B7A8]">
                            {new Date(v.created_at).toLocaleDateString("fr-FR")}
                            {estCredit
                              ? ` · crédit restant ${formatMad(reste)}`
                              : v.status === "refunded"
                                ? " · remboursée"
                                : v.status === "cancelled"
                                  ? " · annulée"
                                  : " · soldée"}
                          </p>
                          {v.items.length > 0 ? (
                            <ul
                              className="mt-1.5 space-y-0.5 border-t border-[#8FB59B]/10 pt-1.5"
                              aria-label={`Produits de la vente ${v.reference}`}
                            >
                              {v.items.map((l, idx) => {
                                const base = Number(l.quantity) * Number(l.unit_price) - Number(l.discount ?? 0);
                                const ttc = Math.max(0, base) * (1 + Number(l.tax_rate ?? 0) / 100);
                                return (
                                  <li
                                    key={`${v.id}-${idx}`}
                                    className="flex items-start justify-between gap-2 text-[11px] text-[#DFE7E2]"
                                  >
                                    <span className="min-w-0 truncate">
                                      {l.label}{" "}
                                      <span className="text-[#A7B7A8]">× {Number(l.quantity)}</span>
                                    </span>
                                    <span className="shrink-0 font-semibold">{formatMad(ttc)}</span>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="mt-1 text-[10px] text-[#A7B7A8]">Aucun produit détaillé.</p>
                          )}
                        </li>
                      );
                    })}
                    {!ventes.length && <li className="text-xs text-[#A7B7A8]">Aucune vente.</li>}
                  </ul>
                </section>

                {/* Interventions */}
                <section>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Interventions ({interventions.length})</p>
                  <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto pr-1">
                    {interventions.map((i) => (
                      <li key={i.id} className="rounded-lg bg-[#344440]/50 px-3 py-2 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#DFE7E2]">{i.reference}</span>
                          <span className="rounded-full bg-[#344440] px-2 py-0.5 text-[10px] text-[#E8ECE8]">
                            {STATUTS_INTERVENTION[i.status] ?? i.status}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11px] text-[#A7B7A8]">
                          {i.diagnosis ?? new Date(i.created_at).toLocaleDateString("fr-FR")}
                        </p>
                      </li>
                    ))}
                    {!interventions.length && <li className="text-xs text-[#A7B7A8]">Aucune intervention.</li>}
                  </ul>
                </section>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* Modale création — fiche client professionnelle                 */}
      {/* ------------------------------------------------------------- */}
      {formOpen && (
        <div className="ad-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="nouveau-client-titre">
          <form onSubmit={(e) => void createClient(e)} className="carte form-pro ad-modal-panel w-full max-w-3xl">
            <header className="form-pro__head">
              <div className="min-w-0">
                <p className="form-pro__eyebrow">CRM garage · fiche client</p>
                <h2 id="nouveau-client-titre" className="titre-or mt-1 text-2xl font-extrabold">Nouveau client</h2>
                <p className="mt-1 text-sm text-[#A7B7A8]">
                  Créé une seule fois, disponible immédiatement au POS, dans les devis et les interventions.
                </p>
              </div>
              <button type="button" onClick={() => setFormOpen(false)} className="form-pro__close" aria-label="Fermer">×</button>
            </header>

            {erreurs.length > 0 && (
              <div role="alert" className="form-pro__erreurs">
                <p className="font-bold">Corrigez les points suivants :</p>
                <ul>{erreurs.map((e) => <li key={e}>• {e}</li>)}</ul>
              </div>
            )}

            <fieldset className="form-section">
              <legend>Type de client</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {TYPES_CLIENT.map((t) => {
                  const actif = form.clientType === t.valeur;
                  return (
                    <button
                      key={t.valeur}
                      type="button"
                      aria-pressed={actif}
                      onClick={() => setForm({ ...form, clientType: t.valeur })}
                      className={`form-choice ${actif ? "is-active" : ""}`}
                    >
                      <span className="form-choice__label">{t.label}</span>
                      <span className="form-choice__desc">{t.description}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Identité &amp; contact</legend>
              <div className="form-grid">
                <label className="form-field">
                  <span>Code client *</span>
                  <input required className="champ" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} autoComplete="off" />
                  <small>Généré automatiquement. Modifiable si votre codification est différente.</small>
                </label>
                <label className="form-field">
                  <span>Nom complet *</span>
                  <input required className="champ" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="name" placeholder="Ex. Youssef El Amrani" />
                </label>
                <label className="form-field">
                  <span>Téléphone *</span>
                  <input required type="tel" inputMode="tel" className="champ" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" placeholder="0612345678" />
                  <small>Format marocain : 05 / 06 / 07 / 08 + 8 chiffres.</small>
                </label>
                <label className="form-field">
                  <span>Email</span>
                  <input type="email" className="champ" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" placeholder="client@exemple.ma" />
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Adresse</legend>
              <div className="form-grid">
                <label className="form-field">
                  <span>Adresse</span>
                  <input className="champ" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} autoComplete="street-address" placeholder="N° et rue" />
                </label>
                <label className="form-field">
                  <span>Ville</span>
                  <ChampVille value={form.city} onChange={(v) => setForm({ ...form, city: v })} ariaLabel="Ville" placeholder="Agadir" inputClassName="champ w-full" />
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Informations professionnelles <span className="form-section__hint">(entreprise, flotte, revendeur)</span></legend>
              <div className="form-grid">
                <label className="form-field">
                  <span>ICE</span>
                  <input className="champ" inputMode="numeric" maxLength={15} value={form.ice} onChange={(e) => setForm({ ...form, ice: e.target.value.replace(/\D/g, "") })} placeholder="15 chiffres" />
                </label>
                <label className="form-field">
                  <span>Registre de commerce (RC)</span>
                  <input className="champ" value={form.rc} onChange={(e) => setForm({ ...form, rc: e.target.value })} placeholder="Ex. 12345" />
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Premier véhicule <span className="form-section__hint">(optionnel)</span></legend>
              <div className="form-grid form-grid--3">
                <div className="sm:col-span-3">
                  <PaireMarqueModele
                    marqueNom={form.marque}
                    modeleNom={form.modele}
                    surMarque={(nom) => setForm({ ...form, marque: nom })}
                    surModele={(nom) => setForm({ ...form, modele: nom })}
                  />
                </div>
                <label className="form-field">
                  <span>Immatriculation</span>
                  <input className="champ" value={form.plaque} onChange={(e) => setForm({ ...form, plaque: e.target.value.toUpperCase() })} placeholder="12345-A-1" />
                </label>
                <label className="form-field">
                  <span>Année</span>
                  <input className="champ" type="number" min="1950" max="2100" value={form.annee} onChange={(e) => setForm({ ...form, annee: e.target.value })} placeholder="2019" />
                </label>
                <label className="form-field">
                  <span>Kilométrage</span>
                  <input className="champ" type="number" min="0" step="1" value={form.kilometrage} onChange={(e) => setForm({ ...form, kilometrage: e.target.value })} placeholder="85000" />
                </label>
              </div>
              <p className="form-hint">Une plaque déjà enregistrée dans le garage ne sera pas dupliquée.</p>
            </fieldset>

            <fieldset className="form-section">
              <legend>Notes internes</legend>
              <label className="form-field">
                <span>Observations</span>
                <textarea className="champ min-h-24 py-2" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Préférences, historique, informations utiles à l’équipe…" />
              </label>
            </fieldset>

            <footer className="form-pro__foot">
              <p className="form-pro__footnote">* Champs obligatoires — la fiche est enregistrée dans Supabase.</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => { if (peutAbandonner(objetModifie(form, FORM_CLIENT_VIDE))) setFormOpen(false); }} className="btn-sec px-4 py-2 text-sm">Annuler</button>
                <button disabled={saving} type="submit" className="btn-or px-5 py-2 text-sm">
                  {saving ? "Enregistrement…" : "Créer le client"}
                </button>
              </div>
            </footer>
          </form>
        </div>
      )}
    </section>
  );
}

/** Alerte d'échéance réelle (jamais inventée) : proche ou en retard. */
function alerteEcheanceLocale(echeance: string | null): { label: string; couleur: string } | null {
  if (!echeance) return null;
  const d = new Date(echeance);
  if (Number.isNaN(d.getTime())) return null;
  const jours = Math.ceil((d.getTime() - Date.now()) / 86400000);
  if (jours < 0) return { label: `En retard (${Math.abs(jours)} j)`, couleur: "#E8A49F" };
  if (jours <= 7) return { label: `Échéance proche (${jours} j)`, couleur: "#F2D58A" };
  return { label: `Échéance ${d.toLocaleDateString("fr-FR")}`, couleur: "#DFE7E2" };
}

/**
 * Sous-tableau de la flotte d'un client (déplié sous sa ligne).
 * Une ligne par véhicule : marque, modèle, immatriculation, total des ventes
 * rattachées, total payé, crédit restant, échéance réelle (si elle existe),
 * « Ouvrir la fiche » et « Régler ». Les ventes sans véhicule associé ont leur
 * propre rubrique. Aucune dette n'est attribuée à un véhicule arbitrairement.
 */
type CreditVehiculeLigne = CreditsClient["vehicules"][number];

/** Colonnes de la vue smartphone (cartes) de la flotte — mêmes données que le
 *  tableau des véhicules de SousTableauFlotte. */
const VEHICULE_CREDITS_CARTES: ColonneDataTable<CreditVehiculeLigne>[] = [
  { cle: "vehicule", libelle: "Véhicule", cartePrimaire: true, render: (v) => <span className="font-semibold text-[#E8ECE8]">{v.brand} {v.model}</span> },
  { cle: "plate", libelle: "Immatriculation", cartePrimaire: true, render: (v) => <span className="font-mono">{v.plate}</span> },
  { cle: "totalVentes", libelle: "Total ventes", numerique: true, render: (v) => afMAD(v.totalVentesCent) },
  { cle: "totalPaye", libelle: "Total payé", numerique: true, render: (v) => afMAD(v.totalPayeCent) },
  {
    cle: "credit",
    libelle: "Crédit restant",
    numerique: true,
    render: (v) => (
      <span className={`font-bold ${v.creditRestantCent > 0 ? "text-[#D6B66F]" : "text-[#5D9E7F]"}`}>
        {afMAD(v.creditRestantCent)}
      </span>
    ),
  },
  {
    cle: "echeance",
    libelle: "Échéance",
    render: (v) => {
      const alerte = alerteEcheanceLocale(v.echeance);
      return alerte ? (
        <span className="font-bold" style={{ color: alerte.couleur }}>
          {alerte.label}
        </span>
      ) : (
        "—"
      );
    },
  },
];

function SousTableauFlotte({
  client,
  credits,
  onOuvrirFicheVehicule,
  onRegler,
  onReglerVehicule,
}: {
  client: Client;
  credits: CreditsClient | null;
  onOuvrirFicheVehicule: (vehiculeId: string) => void;
  onRegler: () => void;
  onReglerVehicule: () => void;
}) {
  if (!credits) return <p className="py-2 text-sm text-[#A7B7A8]">Aucune donnée de crédit.</p>;
  const vehicules = credits.vehicules;
  const sansVehicule = credits.ventesSansVehicule.filter((x) => x.resteCent > 0);
  const nbAvecCredit = vehicules.filter((v) => v.creditRestantCent > 0).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">
          Flotte de {client.full_name} — {vehicules.length} véhicule(s), {nbAvecCredit} avec crédit
        </p>
        {credits.totalCreditCent > 0 && (
          <button type="button" onClick={onRegler} className="btn-or min-h-10 px-4 py-1.5 text-xs">
            Régler tous les véhicules
          </button>
        )}
      </div>

      {vehicules.length === 0 && sansVehicule.length === 0 && (
        <p className="text-xs text-[#A7B7A8]">Aucun véhicule et aucune vente pour ce client.</p>
      )}

      {vehicules.length > 0 && (
        <>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="bg-[#344440]/50 text-[10px] uppercase text-[#A7B7A8]">
              <tr>
                <th className="px-3 py-2">Véhicule</th>
                <th className="px-3 py-2">Immatriculation</th>
                <th className="px-3 py-2 text-right">Total ventes</th>
                <th className="px-3 py-2 text-right">Total payé</th>
                <th className="px-3 py-2 text-right">Crédit restant</th>
                <th className="px-3 py-2">Échéance</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#8FB59B]/10">
              {vehicules.map((v) => {
                const alerte = alerteEcheanceLocale(v.echeance);
                return (
                  <tr key={v.id} className={v.creditRestantCent > 0 ? "bg-[#D6B66F]/5" : undefined}>
                    <td className="px-3 py-2 font-semibold text-[#E8ECE8]">{v.brand} {v.model}</td>
                    <td className="px-3 py-2 font-mono text-[#DFE7E2]">{v.plate}</td>
                    <td className="px-3 py-2 text-right text-[#DFE7E2]">{afMAD(v.totalVentesCent)}</td>
                    <td className="px-3 py-2 text-right text-[#7FBF9E]">{afMAD(v.totalPayeCent)}</td>
                    <td className={`px-3 py-2 text-right font-bold ${v.creditRestantCent > 0 ? "text-[#D6B66F]" : "text-[#5D9E7F]"}`}>
                      {afMAD(v.creditRestantCent)}
                    </td>
                    <td className="px-3 py-2">
                      {alerte ? (
                        <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ color: alerte.couleur, background: "rgba(255,255,255,.06)" }}>
                          {alerte.label}
                        </span>
                      ) : (
                        <span className="text-[#A7B7A8]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button type="button" onClick={() => onOuvrirFicheVehicule(v.id)} className="btn-sec min-h-9 px-2.5 py-1 text-[11px]">
                          Ouvrir la fiche
                        </button>
                        {v.creditRestantCent > 0 && (
                          <button type="button" onClick={onReglerVehicule} className="btn-or min-h-9 px-2.5 py-1 text-[11px]">
                            Régler
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <CartesMobileDataTable
          colonnes={VEHICULE_CREDITS_CARTES}
          lignes={vehicules}
          actions={(v) => (
            <>
              <button type="button" onClick={() => onOuvrirFicheVehicule(v.id)} className="btn-sec min-h-10 px-2.5 py-1 text-[11px]">
                Ouvrir la fiche
              </button>
              {v.creditRestantCent > 0 && (
                <button type="button" onClick={onReglerVehicule} className="btn-or min-h-10 px-2.5 py-1 text-[11px]">
                  Régler
                </button>
              )}
            </>
          )}
        />
        </>
      )}

      {sansVehicule.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Ventes sans véhicule associé ({sansVehicule.length})</p>
          <ul className="mt-1 space-y-1">
            {sansVehicule.map((x) => (
              <li key={x.saleId} className="flex items-center justify-between gap-2 rounded-lg bg-[#344440]/40 px-3 py-2 text-xs">
                <span className="text-[#DFE7E2]">{x.reference}{x.interventionReference ? ` · interv. ${x.interventionReference}` : ""}</span>
                <span className="font-bold text-[#D6B66F]">{afMAD(x.resteCent)}</span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={onRegler} className="btn-or mt-2 min-h-10 px-4 py-1.5 text-xs">Régler ces ventes</button>
        </div>
      )}
    </div>
  );
}

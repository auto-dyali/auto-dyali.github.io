"use client";

/**
 * AUTO DYALI — Manager › Stockage & quotas de l'établissement
 *
 * Permet à un manager de gérer les fichiers de SON établissement uniquement.
 * L'établissement est déterminé côté serveur par current_establishment_id()
 * à partir de l'identité authentifiée (auth.uid()). Un manager ne peut jamais
 * choisir arbitrairement l'identifiant d'un autre établissement.
 *
 * Fonctionnalités :
 *   - Upload de fichiers avec vérification du quota avant écriture (Edge Function upload-storage)
 *   - Consultation des fichiers de l'établissement (RLS storage_files_tenant)
 *   - Téléchargement via URL signée (contrôle d'accès par RLS storage.objects)
 *   - Suppression avec mise à jour correcte du quota (Edge Function delete-storage)
 *   - Affichage du stockage utilisé, disponible et du pourcentage
 *   - Refus explicite lorsque le quota est dépassé
 *
 * Rôles autorisés : manager, employee (via profil establishment_id)
 * Aucun accès à la page Super Admin.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShellApp } from "@/components/shell-app";
import { supabase } from "@/lib/supabase-browser";
import { useNotification } from "@/lib/use-notification";
import { Vide, Erreur } from "@/components/super-admin-page";
import { CartesMobileDataTable, type ColonneDataTable } from "@/components/data-table";

type StorageFile = {
  id: string;
  establishment_id: string;
  category: string;
  bucket_id: string;
  object_path: string;
  size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
  deleted_at: string | null;
};

type EstablishmentStorage = {
  id: string;
  name: string;
  storage_used_bytes: number | null;
  storage_limit_bytes: number | null;
  pourcentage: number | null;
  niveau: string;
};

// Categories match CATEGORIES_STOCKAGE from src/lib/stockage.ts
// Used for the upload form categorization.
const UPLOAD_CATEGORIES = [
  { id: "photos_vehicules", label: "Photos des véhicules et avant/après réparation", accept: ".png,.jpg,.jpeg,.webp,.tiff" },
  { id: "documents_clients", label: "Documents des clients", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { id: "devis", label: "Devis et leurs PDF", accept: ".pdf" },
  { id: "factures", label: "Factures et justificatifs", accept: ".pdf" },
  { id: "fournisseurs", label: "Fournisseurs, bons de commande et factures fournisseurs", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { id: "cheques", label: "Chèques reçus ou remis, et leurs justificatifs", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { id: "autres", label: "Autres pièces jointes de l'établissement", accept: ".pdf,.png,.jpg,.jpeg,.webp,.tiff,.doc,.docx" },
];



export default function StockagePage() {
  const [files, setFiles] = useState<StorageFile[]>([]);
  const [etablissement, setEtablissement] = useState<EstablishmentStorage | null>(null);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<Set<string>>(new Set());
  const [selectedBucket, setSelectedBucket] = useState<string>("photos_vehicules");
  const { success: notifySuccess, error: notifyError } = useNotification();

  async function charger() {
    if (!supabase) return;
    setLoading(true);
    setErreur(null);
    try {
      // Récupérer les fichiers de l'établissement (RLS filtre par current_establishment_id())
      const [fRes, eRes] = await Promise.all([
        supabase.from("establishment_storage_files").select("*").is("deleted_at", null).order("created_at", { ascending: false }),
        supabase.rpc("get_my_profile"),
      ]);
      if (fRes.error) throw fRes.error;
      if (eRes.error) throw eRes.error;

      const profile = (eRes.data ?? [])[0];
      const establishmentId = profile?.establishment_id;

      // Récupérer les infos de stockage de l'établissement
      if (establishmentId) {
        const estRes = await supabase
          .from("establishments")
          .select("id, name, storage_used_bytes, storage_limit_bytes")
          .eq("id", establishmentId)
          .single();
        if (estRes.error) throw estRes.error;
        const e = estRes.data as {
          id: string; name: string; storage_used_bytes: number | null; storage_limit_bytes: number | null;
        };
        const used = e.storage_used_bytes ?? 0;
        const limit = e.storage_limit_bytes ?? 0;
        const pourcentage = limit > 0 ? Math.round((used / limit) * 10000) / 100 : 0;
        let niveau = "ok";
        if (limit > 0) {
          const ratio = used / limit;
          if (ratio >= 0.95) niveau = "critique";
          else if (ratio >= 0.80) niveau = "attention";
        }
        setEtablissement({
          id: e.id,
          name: e.name,
          storage_used_bytes: e.storage_used_bytes,
          storage_limit_bytes: e.storage_limit_bytes,
          pourcentage,
          niveau,
        });
      }

      setFiles((fRes.data ?? []) as StorageFile[]);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur de chargement.");
      notifyError({ title: "Erreur de chargement", message: err instanceof Error ? err.message : "Erreur inconnue" });
    } finally {
      setLoading(false);
    }
  }

  // Chargement initial des fichiers et du quota de l'établissement.
  // Différé d'un tick (même motif que StockModule) pour laisser React finir
  // le montage avant les mises à jour d'état de `charger`.
  useEffect(() => {
    const timer = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Upload direct vers Supabase Storage + enregistrement RPC ----------
  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!supabase) return;

    const category = selectedBucket;
    const bucketInfo = UPLOAD_CATEGORIES.find((b) => b.id === category);
    if (!bucketInfo) {
      setErreur("Catégorie introuvable.");
      return;
    }

    setUploading((prev) => new Set([...prev, file.name]));
    setErreur(null);

    try {
      // CIRCUIT CANONIQUE D'UPLOAD — l'Edge Function `upload-storage` impose le
      // quota CÔTÉ SERVEUR (contrôle exact `used_bytes + taille fichier > quota`
      // → refus AVANT toute écriture Storage, donc aucun fichier orphelin),
      // uploade vers le bucket privé `etablissements`, enregistre dans le
      // registre `establishment_storage_files`, et nettoie tout fichier orphelin
      // en cas d'échec d'enregistrement. L'identité et l'établissement sont
      // résolus côté serveur (jamais depuis le frontend).
      const formData = new FormData();
      formData.append("file", file);
      formData.append("category", category);

      const { data, error } = await supabase.functions.invoke("upload-storage", {
        body: formData,
      });

      if (error) {
        // Extraire le message métier renvoyé par l'Edge Function (ex. QUOTA_DEPASSE)
        let message = error.message;
        try {
          const ctx = (error as unknown as { context?: Response }).context;
          if (ctx && typeof ctx.json === "function") {
            const body = (await ctx.json()) as { error?: string; code?: string };
            if (body?.error) message = body.error;
          }
        } catch {
          /* corps illisible : on garde error.message */
        }
        throw new Error(message);
      }

      if (data && (data as { ok?: boolean }).ok === false) {
        throw new Error((data as { error?: string }).error ?? "Échec de l'upload.");
      }

      setNotice(`Fichier « ${file.name} » uploadé avec succès.`);
      notifySuccess({ title: "Upload réussi", message: `Fichier « ${file.name} » enregistré.` });
      await charger();
    } catch (err) {
      notifyError({ title: "Erreur d'upload", message: err instanceof Error ? err.message : "Erreur inconnue" });
    } finally {
      setUploading((prev) => {
        const next = new Set(prev);
        next.delete(file.name);
        return next;
      });
      e.target.value = "";
    }
  }

  // ---------- Téléchargement ----------
  async function downloadFile(file: StorageFile) {
    if (!supabase) return;
    const { data, error } = await supabase.storage
      .from(file.bucket_id)
      .createSignedUrl(file.object_path, 300);
    if (error) {
      notifyError({ title: "Erreur de téléchargement", message: error.message });
      return;
    }
    window.open(data.signedUrl, "_blank");
  }

  // ---------- Suppression (soft delete via RPC) ----------
  async function supprimerFile(file: StorageFile) {
    if (!window.confirm(`Retirer « ${file.object_path.split("/").pop()} » ? (le fichier ne sera plus visible)`)) return;
    if (!supabase) return;

    setDeleting((prev) => new Set([...prev, file.id]));
    setErreur(null);

    try {
      const { error: deleteError } = await supabase.rpc("retire_establishment_storage_file", {
        p_bucket_id: file.bucket_id,
        p_object_path: file.object_path,
      });

      if (deleteError) throw deleteError;

      setNotice(`Fichier « ${file.object_path.split("/").pop()} » retiré.`);
      notifySuccess({ title: "Retrait réussi", message: `Fichier « ${file.object_path.split("/").pop()} » retiré.` });
      await charger();
    } catch (err) {
      notifyError({ title: "Erreur de suppression", message: err instanceof Error ? err.message : "Erreur inconnue" });
    } finally {
      setDeleting((prev) => {
        const next = new Set(prev);
        next.delete(file.id);
        return next;
      });
    }
  }

  // ---------- Formatage ----------
  function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} Mo`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} Go`;
  }

  function formatDate(s: string | null): string {
    if (!s) return "—";
    return new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  const nivCouleur: Record<string, string> = {
    ok: "bg-[#5D9E7F]/15 text-[#7FBF9E]",
    attention: "bg-[#D6A34D]/15 text-[#D6A34D]",
    critique: "bg-[#C5716B]/15 text-[#C5716B]",
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#252D2D]">
        <p className="text-sm text-[#A7B7A8]">Chargement du stockage…</p>
      </main>
    );
  }

  if (!etablissement) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#252D2D] p-6 text-center">
        <p className="text-sm text-[#C5716B]">Aucun établissement associé à votre compte.</p>
        <Link href="/tableau-de-bord/" className="btn-or px-5 py-2 text-sm">Revenir au tableau de bord</Link>
      </main>
    );
  }

  const limiteBytes = etablissement.storage_limit_bytes ?? 0;
  const usedBytes = etablissement.storage_used_bytes ?? 0;
  const disponible = Math.max(limiteBytes - usedBytes, 0);
  const limiteDepassee = limiteBytes > 0 && usedBytes > limiteBytes;

  /* ----- Vue smartphone : cartes (mêmes données que le tableau) --------- */
  const cartesStockage: ColonneDataTable<StorageFile>[] = [
    { cle: "fichier", libelle: "Fichier", cartePrimaire: true, render: (f) => <span className="font-semibold text-[#F2F7F3]">{f.object_path.split("/").pop()}</span> },
    { cle: "categorie", libelle: "Catégorie", cartePrimaire: true, render: (f) => f.category },
    { cle: "taille", libelle: "Taille", numerique: true, render: (f) => formatSize(f.size_bytes) },
    { cle: "date", libelle: "Uploadé le", render: (f) => formatDate(f.created_at) },
  ];

  /** Actions fichier — réutilisées desktop (colonne droite) et carte mobile. */
  function actionsStockage(f: StorageFile) {
    return (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => downloadFile(f)}
          disabled={uploading.size > 0 || deleting.has(f.id)}
          className="min-h-11 rounded-lg border border-[#8FB59B]/40 px-3.5 py-2 text-xs font-semibold text-[#E8ECE8] transition hover:bg-[#344440] disabled:opacity-40"
        >
          Télécharger
        </button>
        <button
          type="button"
          onClick={() => supprimerFile(f)}
          disabled={deleting.has(f.id)}
          className="min-h-11 rounded-lg border border-[#C5716B]/40 px-3.5 py-2 text-xs font-semibold text-[#C5716B] transition hover:bg-[#C5716B]/10 disabled:opacity-40"
        >
          Supprimer
        </button>
      </div>
    );
  }

  return (
    <ShellApp actif="Stockage fichiers" feature="dashboard" salutation="Stockage &quot;quotas&quot;" sousTitre="Fichiers de votre établissement">
      <main className="min-h-screen bg-[#252D2D] p-4 sm:p-6">
        <div className="max-w-4xl mx-auto">
        {/* En-tête */}
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-[#F2F7F3]">Stockage &amp; quotas</h1>
            <p className="text-sm text-[#A7B7A8]">Fichiers de votre établissement — {etablissement.name}</p>
          </div>
          <Link href="/tableau-de-bord/" className="ad-nav-btn ad-nav-btn--dashboard">← <span className="ad-nav-btn-label">Tableau de bord</span></Link>
        </div>

        {/* Cartes de stockage */}
        <section className="mb-6 grid gap-3 sm:grid-cols-3">
          <article className="carte-premium p-4 bg-[#344440]/40 rounded-xl border border-[#8FB59B]/20">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase">Stockage utilisé</h3>
            <p className="text-xl font-bold text-[#F2F7F3]">{formatSize(etablissement.storage_used_bytes ?? 0)}</p>
          </article>
          <article className="carte-premium p-4 bg-[#344440]/40 rounded-xl border border-[#8FB59B]/20">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase">Stockage disponible</h3>
            <p className="text-xl font-bold text-[#F2F7F3]">{formatSize(disponible)}</p>
          </article>
          <article className={`carte-premium p-4 rounded-xl border ${nivCouleur[etablissement.niveau]}`}>
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase">Taux d&apos;utilisation</h3>
            <p className="text-xl font-bold text-[#F2F7F3]">{etablissement.pourcentage ?? 0}%</p>
            <p className="text-[10px]">
              {etablissement.niveau === "critique" ? "⚠️ Critique (≥95%)" : etablissement.niveau === "attention" ? "⚠️ Attention (≥80%)" : "✅ OK"}
            </p>
          </article>
        </section>

        {/* Alerte si quota dépassé */}
        {limiteDepassee && (
          <div className="mb-6 p-4 rounded-lg bg-[#C5716B]/15 border border-[#C5716B]/40">
            <p className="text-sm text-[#C5716B] font-semibold">
              ⚠️ Quota de stockage dépassé. Vous ne pouvez plus uploader de fichiers jusqu’à réduction de l’utilisation.
            </p>
          </div>
        )}

        {/* Formulaire d'upload */}
        {!limiteDepassee && (
          <section className="mb-6 carte-premium p-5 rounded-xl border border-[#8FB59B]/20">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-[#F2F7F3]">Upload de fichier</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">Catégorie</span>
                <select value={selectedBucket} onChange={(e) => setSelectedBucket(e.target.value)} className="champ mt-1 min-h-11">
                  {UPLOAD_CATEGORIES.map((b) => (
                    <option key={b.id} value={b.id}>{b.label}</option>
                  ))}
                </select>
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">Fichier</span>
                <input
                  type="file"
                  accept={UPLOAD_CATEGORIES.find((b) => b.id === selectedBucket)?.accept || "*"}
                  onChange={uploadFile}
                  disabled={uploading.size > 0}
                  className="champ mt-1 min-h-11"
                />
              </div>
            </div>
            {uploading.size > 0 && (
              <p className="mt-2 text-sm text-[#A7B7A8]">Upload en cours…</p>
            )}
          </section>
        )}

        {/* Liste des fichiers */}
        <section className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-[#F2F7F3]">Fichiers de votre établissement</h2>
          </div>
          {files.length === 0 ? (
            <div className="mt-6"><Vide titre="Aucun fichier" detail="Aucun fichier n'a encore été uploadé pour votre établissement." /></div>
          ) : (
            <div className="carte rounded-xl border border-[#8FB59B]/10">
              {/* Session 3 (UX globale) — défilement horizontal local maîtrisé :
                  le tableau 6 colonnes n'est plus coupé par overflow-hidden. */}
              <div className="table-wrap">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                  <tr>
                    <th className="px-5 py-3">Fichier</th>
                    <th className="px-5 py-3">Catégorie</th>
                    <th className="px-5 py-3">Taille</th>
                    <th className="px-5 py-3">Uploadé le</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FB59B]/10">
                  {files.map((f) => (
                    <tr key={f.id}>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-[#F2F7F3]">{f.object_path.split("/").pop()}</p>
                        <p className="text-[11px] text-[#A7B7A8]">{f.object_path}</p>
                      </td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{f.category}</td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{formatSize(f.size_bytes)}</td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{formatDate(f.created_at)}</td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => downloadFile(f)}
                            disabled={uploading.size > 0 || deleting.has(f.id)}
                            className="min-h-11 rounded-lg border border-[#8FB59B]/40 px-3.5 py-2 text-xs font-semibold text-[#E8ECE8] transition hover:bg-[#344440] disabled:opacity-40"
                          >
                            Télécharger
                          </button>
                          <button
                            type="button"
                            onClick={() => supprimerFile(f)}
                            disabled={deleting.has(f.id)}
                            className="min-h-11 rounded-lg border border-[#C5716B]/40 px-3.5 py-2 text-xs font-semibold text-[#C5716B] transition hover:bg-[#C5716B]/10 disabled:opacity-40"
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
          <CartesMobileDataTable colonnes={cartesStockage} lignes={files} actions={actionsStockage} />
        </section>

        {notice && <p role="status" className="mt-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
        {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}
      </div>
      </main>
    </ShellApp>
  );
}

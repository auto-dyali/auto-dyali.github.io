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

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase-browser";
import { useProfil } from "@/lib/features";
import { useNotification } from "@/lib/use-notification";
import { Chargement, Vide, Erreur } from "@/components/super-admin-page";

type StorageFile = {
  id: string;
  establishment_id: string;
  bucket: string;
  object_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  uploaded_at: string;
  uploaded_by: string | null;
  document_type: string | null;
  reference_id: string | null;
  reference_table: string | null;
};

type EstablishmentStorage = {
  id: string;
  name: string;
  storage_used_bytes: number | null;
  storage_limit_bytes: number | null;
  pourcentage: number | null;
  niveau: string;
};

const BUCKETS = [
  { id: "documents", label: "Documents clients", accept: ".pdf,.png,.jpg,.jpeg,.webp,.tiff" },
  { id: "devis", label: "Devis", accept: ".pdf" },
  { id: "factures", label: "Factures", accept: ".pdf" },
  { id: "fournisseurs", label: "Documents fournisseurs", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { id: "bons_commande", label: "Bons de commande", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { id: "cheques", label: "Chèques / justificatifs", accept: ".pdf,.png,.jpg,.jpeg,.webp" },
  { id: "photos", label: "Photos", accept: ".png,.jpg,.jpeg,.webp,.tiff" },
  { id: "pieces_jointes", label: "Pièces jointes", accept: ".pdf,.png,.jpg,.jpeg,.webp,.tiff,.doc,.docx" },
];

const DOCUMENT_TYPES = [
  "client_document", "devis", "facture", "fournisseur_document",
  "bon_commande", "cheque", "justificatif", "photo", "piece_jointe", "autre",
];

export default function StockagePage() {
  const { role, is, reload: reloadProfil } = useProfil();
  const [files, setFiles] = useState<StorageFile[]>([]);
  const [etablissement, setEtablissement] = useState<EstablishmentStorage | null>(null);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<Set<string>>(new Set());
  const [selectedBucket, setSelectedBucket] = useState<string>("documents");
  const [selectedDocType, setSelectedDocType] = useState<string>("autre");
  const [selectedRefTable, setSelectedRefTable] = useState<string>("");
  const [selectedRefId, setSelectedRefId] = useState<string>("");
  const { success: notifySuccess, error: notifyError } = useNotification();

  async function charger() {
    if (!supabase) return;
    setLoading(true);
    setErreur(null);
    try {
      // Récupérer les fichiers de l'établissement (RLS filtre par current_establishment_id())
      const [fRes, eRes] = await Promise.all([
        supabase.from("storage_files").select("*").order("uploaded_at", { ascending: false }),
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

  useEffect(() => {
    void charger();
  }, []);

  // ---------- Upload via Edge Function ----------
  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!supabase) return;

    const bucket = selectedBucket;
    const bucketInfo = BUCKETS.find((b) => b.id === bucket);
    if (!bucketInfo) {
      setErreur("Bucket introuvable.");
      return;
    }

    setUploading((prev) => new Set([...prev, file.name]));
    setErreur(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("bucket", bucket);
      formData.append("document_type", selectedDocType);
      if (selectedRefTable) formData.append("reference_table", selectedRefTable);
      if (selectedRefId) formData.append("reference_id", selectedRefId);

      const { error: uploadError } = await supabase.functions.invoke("upload-storage", {
        body: formData,
      });

      if (uploadError) throw uploadError;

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
      .from(file.bucket)
      .createSignedUrl(file.object_path, 300);
    if (error) {
      notifyError({ title: "Erreur de téléchargement", message: error.message });
      return;
    }
    window.open(data.signedUrl, "_blank");
  }

  // ---------- Suppression ----------
  async function supprimerFile(file: StorageFile) {
    if (!window.confirm(`Supprimer « ${file.file_name} » ?`)) return;
    if (!supabase) return;

    setDeleting((prev) => new Set([...prev, file.id]));
    setErreur(null);

    try {
      const formData = new FormData();
      formData.append("file_id", file.id);

      const { error: deleteError } = await supabase.functions.invoke("delete-storage", {
        body: formData,
      });

      if (deleteError) throw deleteError;

      setNotice(`Fichier « ${file.file_name} » supprimé.`);
      notifySuccess({ title: "Suppression réussie", message: `Fichier « ${file.file_name} » supprimé.` });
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

  // Refus d'accès si le rôle n'est pas autorisé
  if (!is(["manager", "employee"])) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#252D2D] p-6 text-center">
        <p className="text-sm text-[#C5716B]">Accès refusé : cette page est réservée aux gestionnaires d’établissement.</p>
        <Link href="/tableau-de-bord/" className="btn-or px-5 py-2 text-sm">Revenir au tableau de bord</Link>
      </main>
    );
  }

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

  return (
    <main className="min-h-screen bg-[#252D2D] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto">
        {/* En-tête */}
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-[#F2F7F3]">Stockage &amp; quotas</h1>
            <p className="text-sm text-[#A7B7A8]">Fichiers de votre établissement — {etablissement.name}</p>
          </div>
          <Link href="/tableau-de-bord/" className="text-sm text-[#8FB59B] hover:underline">← Tableau de bord</Link>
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
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase">Taux d'utilisation</h3>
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
            <div className="grid gap-4 sm:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">Bucket</span>
                <select value={selectedBucket} onChange={(e) => setSelectedBucket(e.target.value)} className="champ mt-1 min-h-10">
                  {BUCKETS.map((b) => (
                    <option key={b.id} value={b.id}>{b.label}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">Type de document</span>
                <select value={selectedDocType} onChange={(e) => setSelectedDocType(e.target.value)} className="champ mt-1 min-h-10">
                  {DOCUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">Table liée</span>
                <input type="text" value={selectedRefTable} onChange={(e) => setSelectedRefTable(e.target.value)} placeholder="clients, devis, factures…" className="champ mt-1 min-h-10" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">ID liée</span>
                <input type="text" value={selectedRefId} onChange={(e) => setSelectedRefId(e.target.value)} placeholder="UUID…" className="champ mt-1 min-h-10" />
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-[#A7B7A8]">Fichier</span>
                <input
                  type="file"
                  accept={BUCKETS.find((b) => b.id === selectedBucket)?.accept || "*"}
                  onChange={uploadFile}
                  disabled={uploading.size > 0}
                  className="champ mt-1 min-h-10"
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
            <div className="carte overflow-hidden rounded-xl border border-[#8FB59B]/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                  <tr>
                    <th className="px-5 py-3">Fichier</th>
                    <th className="px-5 py-3">Bucket</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">Taille</th>
                    <th className="px-5 py-3">Uploadé le</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FB59B]/10">
                  {files.map((f) => (
                    <tr key={f.id}>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-[#F2F7F3]">{f.file_name}</p>
                        <p className="text-[11px] text-[#A7B7A8]">{f.object_path}</p>
                      </td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{f.bucket}</td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{f.document_type ?? "—"}</td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{formatSize(f.size_bytes)}</td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{formatDate(f.uploaded_at)}</td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => downloadFile(f)}
                            disabled={uploading.size > 0 || deleting.has(f.id)}
                            className="rounded-lg border border-[#8FB59B]/40 px-3 py-1.5 text-xs text-[#E8ECE8] hover:bg-[#344440] disabled:opacity-40"
                          >
                            Télécharger
                          </button>
                          <button
                            type="button"
                            onClick={() => supprimerFile(f)}
                            disabled={deleting.has(f.id)}
                            className="rounded-lg border border-[#C5716B]/40 px-3 py-1.5 text-xs text-[#C5716B] hover:bg-[#C5716B]/10 disabled:opacity-40"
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
          )}
        </section>

        {notice && <p role="status" className="mt-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
        {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}
      </div>
    </main>
  );
}

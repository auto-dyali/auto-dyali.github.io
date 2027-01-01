"use client";

/**
 * AUTO DYALI — Super Admin › Journal d'activité
 * Historique réel des actions sensibles (audit_log). Recherche,
 * pagination serveur, export CSV. Aucun secret n'est journalisé.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ModulePage } from "@/components/super-admin-module-page";
import { ModuleHeader, Chargement, Vide, Erreur } from "@/components/super-admin-page";
import { downloadCsv } from "@/lib/csv-export";
import { CartesMobileDataTable, type ColonneDataTable } from "@/components/data-table";

type Row = {
  id: string;
  action: string;
  entity: string;
  entity_id: string | null;
  actor_id: string | null;
  establishment_id: string | null;
  payload_json: unknown;
  created_at: string;
};

const TAILLE = 20;

export default function AuditPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [recherche, setRecherche] = useState("");

  useEffect(() => {
    let vivant = true;
    const charger = async () => {
      if (!supabase) return;
      setLoading(true);
      setErreur(null);
      const q = recherche.trim().replace(/[,%()]/g, " ");
      let query = supabase
        .from("audit_log")
        .select("id, action, entity, entity_id, actor_id, establishment_id, payload_json, created_at", { count: "exact" });
      if (q) query = query.or(`action.ilike.%${q}%,entity.ilike.%${q}%,entity_id.ilike.%${q}%`);
      const { data, error, count } = await query.order("created_at", { ascending: false }).range((page - 1) * TAILLE, page * TAILLE - 1);
      if (!vivant) return;
      if (error) setErreur(error.message);
      else {
        setRows((data ?? []) as Row[]);
        setTotal(count ?? 0);
      }
      setLoading(false);
    };
    void charger();
    return () => {
      vivant = false;
    };
  }, [page, recherche]);

  const totalPages = Math.max(1, Math.ceil(total / TAILLE));

  function resumePayload(p: unknown): string {
    if (p === null || p === undefined) return "—";
    try {
      const s = JSON.stringify(p);
      return s.length > 140 ? `${s.slice(0, 140)}…` : s;
    } catch {
      return String(p);
    }
  }

  async function exporter() {
    if (!supabase) return;
    const q = recherche.trim();
    let query = supabase
      .from("audit_log")
      .select("id, action, entity, entity_id, actor_id, establishment_id, payload_json, created_at");
    if (q) query = query.or(`action.ilike.%${q.replace(/[,%()]/g, " ")}%,entity.ilike.%${q.replace(/[,%()]/g, " ")}%,entity_id.ilike.%${q.replace(/[,%()]/g, " ")}%`);
    const { data, error } = await query.order("created_at", { ascending: false }).limit(2000);
    if (error) { setErreur(error.message); return; }
    downloadCsv(
      `auto-dyali-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Date", "Acteur (ID)", "Établissement", "Action", "Entité", "ID cible", "Contexte"],
      ((data ?? []) as Row[]).map((r) => [
        new Date(r.created_at).toLocaleString("fr-FR"),
        r.actor_id ?? "",
        r.establishment_id ?? "",
        r.action,
        r.entity,
        r.entity_id ?? "",
        resumePayload(r.payload_json),
      ])
    );
  }

  /* ----- Vue smartphone : cartes (mêmes données que le tableau) --------- */
  const cartesAudit: ColonneDataTable<Row>[] = [
    { cle: "action", libelle: "Action", cartePrimaire: true, render: (r) => <span className="font-semibold text-[#D8DAD5]">{r.action}</span> },
    { cle: "date", libelle: "Date", cartePrimaire: true, render: (r) => new Date(r.created_at).toLocaleString("fr-FR") },
    { cle: "acteur", libelle: "Acteur", render: (r) => (r.actor_id ? `${r.actor_id.slice(0, 8)}…` : "—") },
    { cle: "etablissement", libelle: "Établissement", render: (r) => (r.establishment_id ? `${r.establishment_id.slice(0, 8)}…` : "Plateforme") },
    { cle: "entite", libelle: "Entité", render: (r) => r.entity },
    { cle: "idCible", libelle: "ID cible", render: (r) => (r.entity_id ? `${r.entity_id.slice(0, 8)}…` : "—") },
    // Contexte JSON : jamais tronqué sans lecture possible (mission §5) —
    // `sansTroncature` affiche l'intégralité avec retour à la ligne.
    { cle: "contexte", libelle: "Contexte", sansTroncature: true, render: (r) => resumePayload(r.payload_json) },
  ];

  return (
    <ModulePage titre="Journal d'activité">
      <ModuleHeader
        surtitre="AUTO DYALI · Sécurité"
        titre="Journal d'activité"
        description="Historique réel des opérations sensibles : date, acteur, établissement, action et contexte (sans secrets). Recherche, pagination et export CSV."
        action={<button type="button" onClick={() => void exporter()} className="rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#D8DAD5] hover:bg-[#323d37]">Exporter CSV</button>}
      />

      <div className="carte-premium mt-6 flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
        <label className="text-xs text-[#A7AEA8]">
          Recherche (action ou entité)
          <input type="search" value={recherche} onChange={(e) => { setRecherche(e.target.value); setPage(1); }} placeholder="change_plan, onboard_tenant, establishment…" className="champ mt-1 min-h-11 w-full sm:w-96" aria-label="Rechercher dans le journal" />
        </label>
        <p className="text-xs text-[#A7AEA8]"><span className="text-lg font-extrabold text-[#D8DAD5]">{total}</span> entrée(s)</p>
      </div>

      {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}

      {loading ? (
        <div className="mt-6"><Chargement /></div>
      ) : rows.length === 0 ? (
        <div className="mt-6"><Vide titre="Journal vide" detail={recherche ? "Aucune entrée ne correspond." : "Aucune action sensible enregistrée."} /></div>
      ) : (
        <>
          <div className="carte mt-6 hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-sm">
                <thead className="bg-[#323d37]/50 text-xs uppercase text-[#A7AEA8]">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Acteur</th>
                    <th className="px-5 py-3">Établissement</th>
                    <th className="px-5 py-3">Action</th>
                    <th className="px-5 py-3">Entité</th>
                    <th className="px-5 py-3">ID cible</th>
                    <th className="px-5 py-3">Contexte</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C6AA78]/10">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-5 py-3 text-[11px] text-[#A7AEA8] whitespace-nowrap">{new Date(r.created_at).toLocaleString("fr-FR")}</td>
                      <td className="px-5 py-3 text-[11px] font-mono text-[#A7AEA8]">{r.actor_id ? `${r.actor_id.slice(0, 8)}…` : "—"}</td>
                      <td className="px-5 py-3 text-[11px] font-mono text-[#A7AEA8]">{r.establishment_id ? `${r.establishment_id.slice(0, 8)}…` : "Plateforme"}</td>
                      <td className="px-5 py-3 font-semibold text-[#D8DAD5]">{r.action}</td>
                      <td className="px-5 py-3 text-[#A7AEA8]">{r.entity}</td>
                      <td className="px-5 py-3 text-[11px] font-mono text-[#A7AEA8]">{r.entity_id ? `${r.entity_id.slice(0, 8)}…` : "—"}</td>
                      <td className="px-5 py-3 text-[11px] text-[#A7AEA8] max-w-xs truncate" title={resumePayload(r.payload_json)}>{resumePayload(r.payload_json)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="carte mt-6 overflow-hidden">
            <CartesMobileDataTable colonnes={cartesAudit} lignes={rows} />
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="min-h-11 rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#D8DAD5] disabled:opacity-40">Précédent</button>
            <span className="text-sm text-[#A7AEA8]">page {page} / {totalPages}</span>
            <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="min-h-11 rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#D8DAD5] disabled:opacity-40">Suivant</button>
          </div>
        </>
      )}
    </ModulePage>
  );
}

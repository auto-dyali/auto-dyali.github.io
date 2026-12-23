"use client";

/**
 * AUTO DYALI — Super Admin › Chatbot IA & moteur IA.
 *
 * Le chatbot existe désormais réellement (moteur partagé PRO + Super Admin +
 * WhatsApp) : cette page pilote le moteur IA par établissement (moteur local
 * gratuit, Ollama open source local ou Mistral API), les quotas, la langue,
 * les événements et les transferts. État réel constaté côté serveur ; aucun
 * état « connecté » n'est supposé, aucun secret n'est affiché.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase-browser";
import { ModulePage } from "@/components/super-admin-module-page";
import { ModuleHeader, Chargement, Erreur } from "@/components/super-admin-page";
import { AdminChatbotConsole } from "@/components/admin-chatbot-console";

export default function ChatbotPage() {
  const [droits, setDroits] = useState<{ plan_code: string; feature_key: string; enabled: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      if (!supabase) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data, error } = await supabase.from("plan_features").select("plan_code, feature_key, enabled").in("feature_key", ["ai", "automation"]);
      if (error) setErreur(error.message);
      else setDroits((data ?? []) as { plan_code: string; feature_key: string; enabled: boolean }[]);
      setLoading(false);
    })();
  }, []);

  const resume = useMemo(() => {
    const m = new Map<string, { ai: boolean; automation: boolean }>();
    for (const d of droits) {
      const cur = m.get(d.plan_code) ?? { ai: false, automation: false };
      if (d.feature_key === "ai") cur.ai = d.enabled;
      if (d.feature_key === "automation") cur.automation = d.enabled;
      m.set(d.plan_code, cur);
    }
    return [...m.entries()];
  }, [droits]);

  return (
    <ModulePage titre="Chatbot IA">
      <ModuleHeader
        surtitre="AUTO DYALI · Automatisations & IA"
        titre="Chatbot IA & moteur IA"
        description="Moteur partagé AUTO DYALI PRO + Super Admin + WhatsApp : configuration IA par établissement (local gratuit / Ollama / Mistral), quotas, langue, transferts et événements. État réel serveur, aucun secret affiché."
        action={
          <Link href="/super-admin/whatsapp/" className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">
            Centre WhatsApp & Chatbot
          </Link>
        }
      />

      {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}

      {/* Moteur IA : configuration et supervision (mêmes RPC agrégées que WhatsApp). */}
      <AdminChatbotConsole variante="chatbot" />

      <div className="carte mt-6 overflow-hidden">
        <div className="border-b border-[#8FB59B]/10 p-5">
          <h2 className="font-bold">Droits par forfait (réels)</h2>
          <p className="mt-1 text-xs text-[#A7B7A8]">
            Ce que chaque forfait autorise aujourd’hui pour l’assistant IA — modifiable depuis Plans &amp; fonctionnalités.
            Le Super Admin dispose toujours de son propre assistant (statistiques agrégées uniquement).
          </p>
        </div>
        {loading ? (
          <div className="p-5"><Chargement /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-5 py-3">Forfait</th><th className="px-5 py-3 text-center">AUTO DYALI AI</th><th className="px-5 py-3 text-center">Automatisations</th></tr></thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {resume.map(([code, d]) => (
                  <tr key={code}>
                    <td className="px-5 py-4 font-semibold uppercase">{code}</td>
                    <td className="px-5 py-4 text-center">{d.ai ? "Activé" : "Désactivé"}</td>
                    <td className="px-5 py-4 text-center">{d.automation ? "Activé" : "Désactivé"}</td>
                  </tr>
                ))}
                {resume.length === 0 && <tr><td colSpan={3} className="px-5 py-6 text-center text-sm text-[#A7B7A8]">Aucun droit IA configuré.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="carte-premium mt-6 p-5">
        <h2 className="font-bold">Fournisseurs IA et coûts réels</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-[#A7B7A8]">
          <li><strong className="text-[#DFE7E2]">Moteur local AUTO DYALI</strong> : règles + lectures Supabase réelles sous RLS. Gratuit, aucune clé, aucun appel externe. C’est le repli garanti.</li>
          <li><strong className="text-[#DFE7E2]">Ollama</strong> : logiciel libre gratuit, exécuté sur un serveur local (coût matériel/électricité). URL et modèle définis dans les secrets serveur (<span className="font-mono text-[11px]">OLLAMA_BASE_URL</span>, <span className="font-mono text-[11px]">OLLAMA_MODEL</span>).</li>
          <li><strong className="text-[#DFE7E2]">Mistral API</strong> : généralement payant à l’usage ; clé stockée uniquement côté serveur (<span className="font-mono text-[11px]">MISTRAL_API_KEY</span>). Aucune souscription n’est modifiée depuis cette page.</li>
          <li><strong className="text-[#DFE7E2]">WhatsApp Business Platform (Meta)</strong> : service distinct, frais éventuels selon pays/usage ; l’envoi réel exige un compte Meta, des modèles approuvés et des secrets serveur.</li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/super-admin/plans/" className="btn-or px-4 py-2 text-sm">Plans &amp; fonctionnalités</Link>
          <Link href="/super-admin/rapports/" className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">Voir les rapports</Link>
        </div>
      </div>
    </ModulePage>
  );
}

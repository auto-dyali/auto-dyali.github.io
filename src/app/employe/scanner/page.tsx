"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";

export default function ScannerPage() {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(async () => {
      if (!supabase) { router.replace("/connexion/"); return; }
      const { data: session } = await supabase.auth.getSession();
      const user = session.session?.user;
      if (!user) { router.replace("/connexion/"); return; }
      const { data: profile } = await supabase.from("profiles").select("role, is_active").eq("id", user.id).maybeSingle();
      const p = profile as { role?: string; is_active?: boolean } | null;
      if (!p || p.role !== "employee" || p.is_active === false) { router.replace("/connexion/"); return; }
      setOk(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, [router]);

  if (!ok) return <main className="min-h-screen bg-[#252D2D] p-5 text-[#A7B7A8]">Chargement…</main>;
  return (
    <main className="min-h-screen bg-[#252D2D] p-5 text-[#E8ECE8]">
      <button type="button" onClick={() => router.replace("/employe/")} className="text-sm text-[#8FB59B]">← Retour</button>
      <h1 className="titre-or mt-6 text-2xl font-extrabold">Scanner produit</h1>
      <p className="mt-2 text-sm text-[#A7B7A8]">Fonction de scan réservée aux terminaux autorisés. Aucune action POS n’est disponible depuis cet espace.</p>
      <div className="carte mt-8 flex min-h-56 items-center justify-center text-center text-sm text-[#A7B7A8]">Scanner indisponible sur cet appareil.</div>
    </main>
  );
}

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * Redirection douce de l'ancienne page « Achats » (doublon consolidé —
 * mission ACHATS PRO V2, P0-C) vers l'entrée officielle unique
 * « Fournisseurs & Achats » (/tableau-de-bord/fournisseurs).
 * Le lien visible sert de repli sans JavaScript et pour l'accessibilité.
 */
export function RedirectAchats() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/tableau-de-bord/fournisseurs");
  }, [router]);
  return (
    <div className="apparaitre flex min-h-[50vh] items-center justify-center p-6">
      <div className="carte max-w-md space-y-3 p-6 text-center">
        <h2 className="titre-or text-lg font-extrabold">Page fusionnée</h2>
        <p className="text-sm text-[#A7B7A8]">
          « Achats » a fusionné dans l&apos;entrée officielle « Fournisseurs &amp; Achats ».
          Redirection en cours…
        </p>
        <Link href="/tableau-de-bord/fournisseurs" className="btn-or inline-block px-4 py-2 text-sm">
          Continuer vers Fournisseurs &amp; Achats
        </Link>
      </div>
    </div>
  );
}

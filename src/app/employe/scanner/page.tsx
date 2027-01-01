"use client";
import { PageNavPremium } from "@/components/page-nav-premium";
import { EmployeShell } from "@/components/employe-shell";

/**
 * Session 3 (UX globale) — navigation premium Employé : le bouton « ← Retour »
 * manuel est remplacé par la barre premium (retour intelligent + Accueil +
 * fil d'Ariane). Contenu métier inchangé.
 */
export default function ScannerPage() {
  return (
    <EmployeShell actif="Scanner">
      <PageNavPremium espace="employe" />
      <h1 className="titre-or mt-2 text-2xl font-extrabold">Scanner produit</h1>
      <p className="mt-2 text-sm text-[#A7AEA8]">Placez le code-barres du produit dans le champ de scan. La recherche est disponible depuis le point de vente.</p>
      <div className="carte mt-8 flex min-h-56 items-center justify-center text-center text-sm text-[#A7AEA8]">Scanner disponible sur terminal tactile</div>
    </EmployeShell>
  );
}
"use client";

/**
 * AUTO DYALI — Super Admin › Souscription de forfait (Subscription Studio)
 * Page d'entrée du Subscription Studio MEGA PRO Enterprise Premium.
 *
 * AUTO_D (11/12/2026) — correctif « double menu latéral » :
 * cette page rend UN SEUL `ModulePage` (donc une seule barre latérale
 * `SuperAdminShell`). `SubscriptionStudio` ne rend plus son propre
 * `ModulePage` : auparavant, la page ET le composant imbriquaient chacun un
 * shell complet, ce qui superposait deux barres latérales identiques et deux
 * en-têtes. L'en-tête du studio est désormais porté par le composant lui-même
 * (avec ses actions « Gérer les forfaits » et « Nouveau forfait »), la page
 * ne fournissant plus que le shell.
 */

import { SubscriptionStudio } from "@/components/subscription-studio";
import { ModulePage } from "@/components/super-admin-module-page";

export default function SouscriptionPage() {
  return (
    <ModulePage titre="Souscription de forfait">
      <SubscriptionStudio />
    </ModulePage>
  );
}

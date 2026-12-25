import { ShellApp } from "@/components/shell-app";
import { RedirectAchats } from "@/components/achats-redirect";

/**
 * Doublon consolidé (mission ACHATS PRO V2, P0-C) : l'entrée officielle est
 * « Fournisseurs & Achats » (/tableau-de-bord/fournisseurs). Cette route
 * conserve son URL (favoris, bookmarks, forfaits silver/gold) et redirige
 * vers le dashboard achats officiel — rendu dans le ShellApp (règle du
 * dépôt : un seul menu ; test scripts/test-shell-pages.mjs).
 * Gating : feature « suppliers » (tous forfaits) pour que la redirection
 * soit effective sur tous les plans, y compris standard.
 */
export default function AchatsPage() {
  return (
    <ShellApp
      actif="Fournisseurs & Achats"
      feature="suppliers"
      salutation="Achats"
      sousTitre="Page fusionnée dans Fournisseurs & Achats"
    >
      <RedirectAchats />
    </ShellApp>
  );
}

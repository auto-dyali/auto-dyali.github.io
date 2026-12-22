import { ShellApp } from "@/components/shell-app";
import { CentreWhatsApp } from "@/components/centre-whatsapp";

/**
 * AUTO DYALI — Centre WhatsApp (espace centralisé).
 *
 * Ouvert depuis l'icône globale de la barre latérale / en-tête (composant
 * partagé). Accès conditionné : rôle (shell global : manager / saas_admin /
 * caissier) ET fonctionnalité « whatsapp » du forfait (moteur de droits,
 * migration 0009) — sinon écran « module non inclus ».
 */
export default function WhatsappPage() {
  return (
    <ShellApp
      actif="Centre WhatsApp"
      feature="whatsapp"
      salutation="Centre WhatsApp"
      sousTitre="Rappels de dépôt, messages clients et suivi réel des envois"
    >
      <div className="apparaitre">
        <CentreWhatsApp />
      </div>
    </ShellApp>
  );
}

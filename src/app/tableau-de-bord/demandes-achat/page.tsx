import { ShellApp } from "@/components/shell-app";
import { DemandeAchatModule } from "@/components/demande-achat-module";

export default function DemandesAchatPage() {
  return (
    <ShellApp
      actif="Demandes d’achat"
      feature="suppliers"
      salutation="Demandes d’achat"
      sousTitre="Demandes d’achat fournisseur avec validation Manager"
    >
      <div className="apparaitre">
        <DemandeAchatModule />
      </div>
    </ShellApp>
  );
}

import { ShellApp } from "@/components/shell-app";
import { FournisseursModule } from "@/components/suppliers-module";

export default function FournisseursPage() {
  return (
    <ShellApp
      actif="Fournisseurs & Achats"
      feature="suppliers"
      salutation="Fournisseurs & Achats"
      sousTitre="Commandes, réceptions et dettes"
    >
      <div className="apparaitre">
        <FournisseursModule />
      </div>
    </ShellApp>
  );
}

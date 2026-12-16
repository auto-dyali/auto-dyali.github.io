import { ShellApp } from "@/components/shell-app";
import { FournisseursModule } from "@/components/suppliers-module";

export default function FournisseursPage() {
  return (
    <ShellApp
      actif="Fournisseurs & Achats"
      feature="suppliers"
      salutation="Fournisseurs & Achats"
      sousTitre="Fournisseurs, bons de commande, BL, réceptions, factures, retours & avoirs"
    >
      <div className="apparaitre">
        <FournisseursModule />
      </div>
    </ShellApp>
  );
}

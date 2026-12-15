"use client";

import { ModulePage } from "@/components/super-admin-module-page";
import { ModuleHeader } from "@/components/super-admin-page";
import { ThemeCustomizer } from "@/components/theme-customizer";

export default function SuperAdminThemesPage() {
  return (
    <ModulePage titre="Personnalisation des thèmes">
      <ModuleHeader
        surtitre="AUTO DYALI · Thèmes"
        titre="Personnalisation des thèmes"
        description="Centre de personnalisation graphique Super Admin / AUTO DYALI PRO. Les changements sont enregistrés en base et persistent après reconnexion."
      />
      <ThemeCustomizer
        scope="super_admin_global"
        allowedThemeTypes={["super_admin", "auto_dyali_pro"]}
      />
    </ModulePage>
  );
}

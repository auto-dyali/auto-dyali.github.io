/**
 * AUTO DYALI — Enregistrement du résolveur d'alias `@/...` pour Node.
 *
 * Importé via : node --import ./scripts/register-alias.mjs <script>
 *
 * Compatibilité : `module.registerHooks()` (Node >= 22.15, API synchrone)
 * est préféré ; sinon repli sur `module.register()` (Node >= 20.6, API
 * asynchrone — dépréciée mais fonctionnelle sur les versions antérieures).
 */
import { pathToFileURL } from "node:url";
import * as mod from "node:module";
import { resolve } from "./pos-alias-loader.mjs";

if (typeof mod.registerHooks === "function") {
  mod.registerHooks({ resolve });
} else {
  mod.register("./pos-alias-loader.mjs", pathToFileURL(import.meta.filename));
}

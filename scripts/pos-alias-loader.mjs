/**
 * AUTO DYALI — Résolveur d'alias pour Node (ESM).
 *
 * Le code applicatif utilise l'alias Next.js `@/...` → `src/...`.
 * Node ne le connaît pas : ce hook le traduit vers le fichier réel
 * (extensions essayées dans l'ordre : .ts, .tsx, .js, .mjs, /index.ts).
 *
 * Usage (scripts d'intégration uniquement) :
 *   node --import ./scripts/register-alias.mjs <script>
 */
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve as resolvePath } from "node:path";

const RACINE = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"];

/** Résout "@/lib/x" vers le fichier existant le plus proche. */
export function resoudreAlias(specifier) {
  const cible = resolvePath(RACINE, "src", specifier.slice(2));
  for (const ext of EXTENSIONS) {
    const candidat = `${cible}${ext}`;
    if (ext !== "" && existsSync(candidat)) return candidat;
    if (ext === "" && existsSync(candidat) && !candidat.endsWith("/")) {
      // Un fichier sans extension n'est pas importable : on continue.
      continue;
    }
  }
  return `${cible}.ts`;
}

export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    return nextResolve(pathToFileURL(resoudreAlias(specifier)).href, context);
  }
  return nextResolve(specifier, context);
}

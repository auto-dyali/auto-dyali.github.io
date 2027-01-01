import { defineConfig } from '@playwright/test';

/**
 * Répertoire de sortie isolable : deux exécutions Playwright simultanées ne
 * doivent jamais partager le même dossier, car Playwright nettoie `outputDir`
 * au démarrage (ce qui supprimait les traces/artefacts d'un run en cours et
 * provoquait `browserContext.close: ENOENT`).
 */
const outputDir = process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results';

export default defineConfig({
  testDir: './tests/e2e',
  outputDir,
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000',
    trace: 'retain-on-failure',
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
    // Restriction réseau process/navigateur pour les tests locaux reset-compte:
    // empêche toute résolution/routage hors localhost (défense en profondeur,
    // en complément du blocage Playwright dans les specs).
    ...(process.env.RESET_E2E_LOCAL === '1'
      ? {
          launchOptions: {
            args: [
              '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1,EXCLUDE ::1',
              '--disable-background-networking',
            ],
          },
        }
      : {}),
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://localhost:3000',
        reuseExistingServer: true,
        timeout: 120_000,
      },
});

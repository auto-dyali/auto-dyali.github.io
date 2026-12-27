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

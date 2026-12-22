import { defineConfig } from '@playwright/test';
import type { Options } from './tests/e2e/fixtures';
import { GROUPS } from './tests/e2e/modules';

const tags = Object.keys(GROUPS) as (keyof typeof GROUPS)[];

// Banc e2e dans Foundry, sur le poste seulement, par le service de bancs (tests/e2e/kit/) : `npm run test:e2e`.
export default defineConfig<Options>({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './tests/e2e/global-setup.ts',
  // Un banc = un monde : les essais passent un par un.
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // Le reporter du kit envoie l'avancement au service.
  reporter: [['list'], ['./tests/e2e/kit/reporter.mjs']],
  outputDir: 'test-results',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 30_000,
    // Le canevas sur la carte graphique : sans écran, Chromium le dessine sinon en logiciel, très lentement.
    launchOptions:
      process.platform === 'win32'
        ? {
            args: [
              '--use-angle=d3d11',
              '--enable-gpu',
              '--ignore-gpu-blocklist',
              '--enable-gpu-rasterization',
            ],
          }
        : {},
  },
  // Changer les modules actifs recharge les pages : les essais de même liste sont joués ensemble, par étiquette.
  projects: [
    { name: 'base', grepInvert: new RegExp(tags.join('|')) },
    ...tags.map((tag) => ({
      name: tag.slice(1),
      grep: new RegExp(tag),
      use: { extraModules: GROUPS[tag] },
    })),
  ],
});

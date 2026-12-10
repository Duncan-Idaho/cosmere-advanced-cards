import { defineConfig } from '@playwright/test';

// Banc e2e dans Foundry, sur le poste seulement (licence) : `npm run test:e2e`.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './tests/e2e/global-setup.ts',
  // Un seul monde partagé : les essais passent un par un.
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  outputDir: 'test-results',
  use: {
    // Posée par global-setup avant le démarrage des processus d'essai.
    baseURL: process.env.E2E_BASE_URL,
    trace: 'retain-on-failure',
  },
});

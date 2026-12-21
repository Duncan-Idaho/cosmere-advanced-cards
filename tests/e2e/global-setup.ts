// Lance une instance neuve et peuple son monde ; la fonction rendue arrête le serveur.
import { chromium } from '@playwright/test';
import { join, leave } from './foundry';
import { INSTANCE_NAME, startInstance } from './instance';
import { enableModule, seedWorld } from './seed';
import { WORLD } from './world';

export default async function globalSetup(): Promise<() => void> {
  // dist/ : le module construit (`npm run build`, fait par `npm run test:e2e`).
  const instance = await startInstance('dist');
  try {
    // Lu par la configuration dans les processus des essais.
    process.env.E2E_BASE_URL = instance.url;
    const browser = await chromium.launch();
    try {
      const gm = await join(browser, instance.url, WORLD.gm);
      await enableModule(gm.page);
      await seedWorld(gm.page);
      await leave(gm);
    } finally {
      await browser.close();
    }
  } catch (error) {
    instance.stop();
    throw error;
  }
  return () => {
    if (process.env.E2E_KEEP) {
      console.log(`Instance ${INSTANCE_NAME} laissée en marche (E2E_KEEP) : ${instance.url}`);
    } else {
      instance.stop();
    }
  };
}

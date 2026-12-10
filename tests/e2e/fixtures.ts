import { expect, test as base } from '@playwright/test';
import { join, leave, type Session } from './foundry';
import { WORLD } from './world';

interface Fixtures {
  /** Le MJ, sans canvas. */
  gm: Session;
  /** L'utilisateur joueur, propriétaire du personnage, avec canvas pour voir les jetons. */
  player: Session;
}

export const test = base.extend<Fixtures>({
  gm: async ({ browser, baseURL }, use) => {
    const session = await join(browser, baseURL!, WORLD.gm);
    await use(session);
    await leave(session);
  },
  // Le joueur se connecte après le MJ (`gm` demandé pour l'ordre).
  player: async ({ browser, baseURL, gm }, use) => {
    void gm;
    const session = await join(browser, baseURL!, WORLD.player, { canvas: true });
    await use(session);
    await leave(session);
  },
});

export { expect };

// Attentes dans une page de Foundry.
import type { Page } from '@playwright/test';
import { attendrePret, attendreRepos } from './kit/foundry.mjs';

/** Recharge la page, canevas compris. */
export async function reload(page: Page): Promise<void> {
  await page.reload();
  await attendrePret(page);
  await page.waitForFunction(() => canvas.ready === true);
}

/** Joue `run` sans MJ connecté : il quitte vraiment le monde, puis y revient. */
export async function withoutGm(gm: Page, player: Page, run: () => Promise<void>): Promise<void> {
  const url = gm.url();
  await gm.goto('about:blank');
  try {
    await player.waitForFunction(() => game.users.activeGM === null);
    await run();
  } finally {
    await gm.goto(url);
    await attendrePret(gm);
    await gm.waitForFunction(() => canvas.ready === true);
  }
}

/** Le plus long délai du module : `DELAY` de `src/features/stances/positions.ts` ; les cartes se redessinent après 100. */
const MODULE_DELAY = 200;

/**
 * Pour vérifier que « rien ne se passe » : chaque page, dans l'ordre donné (celle du geste, puis celles qui observent),
 * n'a plus rien en cours.
 */
export async function settled(...pages: Page[]): Promise<void> {
  const quiet = async () => {
    for (const page of pages) {
      if (!(await attendreRepos(page))) throw new Error('pas de repos après 10 s');
    }
  };
  await quiet();
  // Attente fixe voulue : le module regroupe ses rappels et ses redessins par une minuterie, que repos.mjs ne suit pas.
  // Une minuterie plus longue, posée après elle dans la même page, finit toujours après elle.
  for (const page of pages) {
    await page.evaluate((ms) => new Promise((done) => setTimeout(done, ms)), MODULE_DELAY + 50);
  }
  await quiet();
}

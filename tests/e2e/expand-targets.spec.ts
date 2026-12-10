// Ouverture de la section des cibles (J1.3), par le geste du joueur : cibler un jeton, ouvrir la fiche,
// cliquer une compétence, valider le dialogue de jet du système ; puis la carte chez le MJ et chez le joueur.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { MODULE_ID, WORLD } from './world';

type Mode = 'gm' | 'all' | 'none';

/** La section est-elle ouverte à l'arrivée de la carte, chez chacun ? */
const EXPECTED: Record<Mode, { gm: boolean; player: boolean }> = {
  gm: { gm: true, player: false },
  all: { gm: true, player: true },
  none: { gm: false, player: false },
};

/** Change le réglage en MJ et attend qu'il soit arrivé chez le joueur. */
async function setMode(gm: Page, player: Page, mode: Mode): Promise<void> {
  await gm.evaluate(({ id, mode }) => game.settings.set(id, 'expandTargets', mode), {
    id: MODULE_ID,
    mode,
  });
  await expect
    .poll(() => player.evaluate((id) => game.settings.get(id, 'expandTargets'), MODULE_ID))
    .toBe(mode);
}

/** Le point de l'écran où se trouve le centre d'un jeton. */
const tokenPoint = (page: Page, name: string) =>
  page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
    return { x: x as number, y: y as number };
  }, name);

const targetNames = (page: Page) =>
  page.evaluate(() => [...game.user.targets].map((token: any) => token.name as string));

/** Cible un jeton comme au clavier : souris dessus, touche T. */
async function target(page: Page, name: string): Promise<void> {
  const { x, y } = await tokenPoint(page, name);
  await page.mouse.move(x, y, { steps: 5 });
  await page.keyboard.press('t');
  await expect.poll(() => targetNames(page)).toEqual([name]);
}

/** Ouvre la fiche par un double clic sur le jeton, clique la première compétence, valide le dialogue. */
async function rollSkillFromSheet(page: Page): Promise<string> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();

  const before = await page.evaluate(() => game.messages.size as number);
  await sheet.locator('[data-action="roll-skill"]:visible').first().click();
  const dialog = page.locator('dialog.roll-configuration');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  const id = await page.evaluate(() => game.messages.contents.at(-1).id as string);
  // La fiche couvre le journal chez qui l'a ouverte.
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

/** La section des cibles d'une carte, dans le journal de discussion ouvert par son onglet. */
async function targetsTray(page: Page, messageId: string): Promise<Locator> {
  await page.locator('#sidebar-tabs [data-tab="chat"]').click();
  const card = page.locator(`#chat [data-message-id="${messageId}"]`);
  const tray = card.locator('.chat-card-tray.collapsible:has(.target-list)');
  await expect(tray).toBeVisible();
  await expect(tray.locator('.target .name')).toHaveText([WORLD.adversary]);
  return tray;
}

/** La classe du système, et ce qu'on voit : la hauteur du contenu. */
async function expectOpen(tray: Locator, open: boolean): Promise<void> {
  if (open) await expect(tray).toHaveClass(/(^| )expanded( |$)/);
  else await expect(tray).not.toHaveClass(/(^| )expanded( |$)/);
  const content = tray.locator('.collapsible-content');
  const height = expect.poll(() => content.evaluate((element) => element.clientHeight));
  if (open) await height.toBeGreaterThan(0);
  else await height.toBe(0);
}

/** Remet le monde et l'écran du joueur dans l'état de départ. */
async function restore(gm: Page, player: Page): Promise<void> {
  await player.evaluate(() => {
    for (const token of [...game.user.targets]) {
      (token as any).setTarget(false, { releaseOthers: false });
    }
    for (const app of foundry.applications.instances.values()) {
      if (app.element?.matches('.roll-configuration, .sheet')) void app.close();
    }
  });
  await expect.poll(() => targetNames(player)).toEqual([]);
  await gm.evaluate(async (id) => {
    await ChatMessage.deleteDocuments([], { deleteAll: true });
    await game.settings.set(id, 'expandTargets', 'gm');
  }, MODULE_ID);
}

for (const [mode, expected] of Object.entries(EXPECTED) as [Mode, (typeof EXPECTED)[Mode]][]) {
  const state = (open: boolean) => (open ? 'ouverte' : 'fermée');
  const title = `expandTargets=${mode} : MJ ${state(expected.gm)}, joueur ${state(expected.player)}`;

  test(title, async ({ gm, player }) => {
    try {
      await setMode(gm.page, player.page, mode);
      await target(player.page, WORLD.adversary);
      const messageId = await rollSkillFromSheet(player.page);

      for (const who of ['gm', 'player'] as const) {
        await test.step(who === 'gm' ? 'carte chez le MJ' : 'carte chez le joueur', async () => {
          const { page } = who === 'gm' ? gm : player;
          const tray = await targetsTray(page, messageId);
          await expectOpen(tray, expected[who]);
          // Un vrai clic sur l'en-tête bascule la section, un second la remet.
          const header = tray.locator(':scope > label');
          await header.click();
          await expectOpen(tray, !expected[who]);
          await header.click();
          await expectOpen(tray, expected[who]);
        });
      }

      expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
      expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
    } finally {
      await restore(gm.page, player.page);
    }
  });
}

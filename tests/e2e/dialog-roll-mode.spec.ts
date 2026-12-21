// Mode de jet de la fenêtre de jet du système (#78) : le jet suit le mode choisi en bas du chat, au lieu d'être
// toujours public. Joueur par la fiche (geste réel), MJ par l'API puis la fenêtre.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { rollSkillFromSheet } from './gestures';
import { MODULE_ID, WORLD } from './world';

const setMode = (page: Page, mode: string) =>
  page.evaluate((mode) => game.settings.set('core', 'rollMode', mode), mode);

const whisper = (page: Page, id: string) =>
  page.evaluate((id) => game.messages.get(id).whisper as string[], id);

const userId = (page: Page) => page.evaluate(() => game.user.id as string);

/** Le MJ lance une compétence d'un PNJ : l'API ouvre la fenêtre, il la valide. */
async function gmRolls(page: Page): Promise<string> {
  const before = await page.evaluate(() => game.messages.size as number);
  await page.evaluate((name) => {
    void game.actors.getName(name).rollSkill('ath');
  }, WORLD.adversary);
  const dialog = page.locator('dialog.roll-configuration');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  return page.evaluate(() => game.messages.contents.at(-1).id as string);
}

test('MJ : « MJ privé » cache le résultat au joueur, « public » le montre', async ({
  gm,
  player,
}) => {
  try {
    await setMode(gm.page, 'gmroll');
    const hiddenId = await gmRolls(gm.page);
    expect(await whisper(gm.page, hiddenId)).toEqual([await userId(gm.page)]);
    await expect
      .poll(() =>
        player.page.evaluate((id) => game.messages.get(id)?.isContentVisible === true, hiddenId),
      )
      .toBe(false);

    await setMode(gm.page, 'publicroll');
    const publicId = await gmRolls(gm.page);
    expect(await whisper(gm.page, publicId)).toEqual([]);
    await expect
      .poll(() =>
        player.page.evaluate((id) => game.messages.get(id)?.isContentVisible === true, publicId),
      )
      .toBe(true);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await setMode(gm.page, 'publicroll');
    await gm.page.evaluate(() => ChatMessage.deleteDocuments([], { deleteAll: true }));
  }
});

test('joueur : « soi seul » garde le jet pour lui, le réglage coupé le rend public', async ({
  gm,
  player,
}) => {
  try {
    await setMode(player.page, 'selfroll');
    const selfId = await rollSkillFromSheet(player.page);
    expect(await whisper(player.page, selfId)).toEqual([await userId(player.page)]);

    await gm.page.evaluate((id) => game.settings.set(id, 'dialogRollMode', false), MODULE_ID);
    await expect
      .poll(() => player.page.evaluate((id) => game.settings.get(id, 'dialogRollMode'), MODULE_ID))
      .toBe(false);
    const publicId = await rollSkillFromSheet(player.page);
    expect(await whisper(player.page, publicId)).toEqual([]);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await gm.page.evaluate(async (id) => {
      await game.settings.set(id, 'dialogRollMode', true);
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    }, MODULE_ID);
    await setMode(player.page, 'publicroll');
  }
});

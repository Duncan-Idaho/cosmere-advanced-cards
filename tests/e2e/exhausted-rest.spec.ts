// Exhausted baisse de 1 au repos long (#97), par les gestes du joueur : bouton de repos de la fiche, puis le dialogue.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openSheet } from './gestures';
import { WORLD } from './world';

const stacks = (page: Page) =>
  page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .effects.filter((effect: any) => effect.statuses.has('exhausted'))
        .map((effect: any) => effect.system.stacks as number),
    WORLD.character,
  );

async function exhaust(gm: Page, player: Page, level: number): Promise<void> {
  await gm.evaluate(
    async ({ name, level }) => {
      const actor = game.actors.getName(name);
      await actor.toggleStatusEffect('exhausted', { active: true });
      const effect = actor.effects.find((effect: any) => effect.statuses.has('exhausted'));
      await effect.update({ 'system.stacks': level });
    },
    { name: WORLD.character, level },
  );
  await expect.poll(() => stacks(player)).toEqual([level]);
}

async function restore(gm: Page): Promise<void> {
  await gm.evaluate(async (name) => {
    await game.actors.getName(name).toggleStatusEffect('exhausted', { active: false });
    await ChatMessage.deleteDocuments([], { deleteAll: true });
  }, WORLD.character);
}

const rest = async (sheet: Locator, page: Page, button: string) => {
  await sheet.locator(`[data-action="${button}"]`).click();
  return page.locator('.application.dialog-v2, dialog.application').last();
};

test('repos long : -2 devient -1, puis l’état est retiré ; annuler ou un repos court ne change rien', async ({
  gm,
  player,
}) => {
  try {
    await exhaust(gm.page, player.page, 2);
    const sheet = await openSheet(player.page);

    // Annulé dans le dialogue : rien.
    const dialog = await rest(sheet, player.page, 'long-rest');
    await dialog.locator('[data-action="cancel"]').click();
    await expect(dialog).toHaveCount(0);
    expect(await stacks(player.page)).toEqual([2]);

    // Repos court : rien (le dialogue du repos court est annulé, ce qui suffit à ne rien changer ; le test vise le hook).
    await player.page.evaluate(
      (name) =>
        (globalThis as any).Hooks.callAll('cosmere-rpg.rest', game.actors.getName(name), 'short'),
      WORLD.character,
    );
    expect(await stacks(player.page)).toEqual([2]);

    // Repos long : -1, et un message.
    await (await rest(sheet, player.page, 'long-rest')).locator('[data-action="continue"]').click();
    await expect.poll(() => stacks(player.page)).toEqual([1]);
    await expect
      .poll(() =>
        player.page.evaluate(() =>
          game.messages.contents.some((m: any) => m.content.includes('cac-exhausted-rest')),
        ),
      )
      .toBe(true);

    // Second repos long : l'état est retiré.
    await (await rest(sheet, player.page, 'long-rest')).locator('[data-action="continue"]').click();
    await expect.poll(() => stacks(player.page)).toEqual([]);
  } finally {
    await restore(gm.page);
  }
});

test('réglage « États » coupé : le repos long ne touche pas Exhausted', async ({ gm, player }) => {
  try {
    await gm.page.evaluate(() => game.settings.set('cosmere-advanced-cards', 'conditions', false));
    await exhaust(gm.page, player.page, 2);
    const sheet = await openSheet(player.page);
    await (await rest(sheet, player.page, 'long-rest')).locator('[data-action="continue"]').click();
    await expect
      .poll(() =>
        player.page.evaluate(
          (name) => game.actors.getName(name).system.resources.hea.value,
          WORLD.character,
        ),
      )
      .toBeGreaterThan(0);
    expect(await stacks(player.page)).toEqual([2]);
  } finally {
    await gm.page.evaluate(() => game.settings.set('cosmere-advanced-cards', 'conditions', true));
    await restore(gm.page);
  }
});

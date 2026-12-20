// API et hook (#89) : un autre module (`test-module/`) apporte une source de jet et une règle de coût, jouées par les
// gestes du joueur. Avec `E2E_LIBWRAPPER`, les méthodes du module passent par libWrapper.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors, waitForReady } from './foundry';
import { openSheet } from './gestures';
import { WORLD } from './world';

const TEST_MODULE = 'cac-essai';
const WEAPON = 'Couteau d’essai';

/** Active ou désactive le module d'essai, puis recharge les clients. */
async function toggleTestModule(pages: Page[], active: boolean): Promise<void> {
  await pages[0]!.evaluate(
    async ({ id, active }) => {
      const configuration = { ...game.settings.get('core', 'moduleConfiguration'), [id]: active };
      await game.settings.set('core', 'moduleConfiguration', configuration);
    },
    { id: TEST_MODULE, active },
  );
  for (const page of pages) {
    await page.reload();
    await waitForReady(page);
  }
}

const prepare = (gm: Page) =>
  gm.evaluate(
    async ({ name, weapon }) => {
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [
        {
          name: weapon,
          type: 'weapon',
          system: {
            id: 'e2e-knife',
            equipped: true,
            equip: { hand: 'main_hand' },
            strike: { skill: 'lwp' },
            damage: { formula: '1d4', type: 'keen' },
          },
        },
      ]);
      await actor.update({ 'system.resources.foc.max.override': 3 });
      await actor.update({ 'system.resources.foc.value': 3 });
    },
    { name: WORLD.character, weapon: WEAPON },
  );

const restore = (gm: Page) =>
  gm.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.deleteEmbeddedDocuments(
      'Item',
      actor.items.map((item: any) => item.id),
    );
    await actor.update({
      'system.resources.foc.max.override': null,
      'system.resources.foc.value': 0,
    });
    await ChatMessage.deleteDocuments([], { deleteAll: true });
  }, WORLD.character);

test('API et hook : un autre module apporte une source de jet et une règle de coût', async ({
  gm,
  player,
}) => {
  const page = player.page;
  try {
    await prepare(gm.page);
    await toggleTestModule([gm.page, page], true);
    await page.waitForFunction(() => canvas.ready === true);

    const sheet = await openSheet(page);
    await sheet.locator('nav [data-tab="actions"]').click();
    await sheet
      .locator('app-actor-actions-list-entry li.item.usable', {
        has: page.locator('.name', { hasText: WEAPON }),
      })
      .locator('[data-action="use-item"]')
      .click();

    const consume = page.locator('.item-consume');
    await expect(consume.locator('.cac-cost-note')).toHaveText('Essai : 1 focus');
    await expect(consume.locator('input[type="number"]')).toHaveValue('1');
    await consume.locator('[data-action="continue"]').click();

    const dialog = page.locator('dialog.roll-configuration');
    await expect(dialog.locator('.cac-roll-note')).toContainText('Essai');
    await expect(dialog.locator('.cac-roll-note')).toContainText('Crochet : vu par le hook');
    await expect(dialog.locator('.roll-config.test .roll.die')).toHaveClass(/(^| )advantage/);
    await dialog.locator('[data-action="submit"]').click();

    const lines = page.locator('#chat .cac-roll-source, #chat-notifications .cac-roll-source');
    await expect(lines.filter({ hasText: 'Essai' }).first()).toBeAttached();
    await expect(lines.filter({ hasText: 'Crochet : vu par le hook' }).first()).toBeAttached();
    await expect
      .poll(() =>
        page.evaluate(
          (name) => game.actors.getName(name).system.resources.foc.value as number,
          WORLD.character,
        ),
      )
      .toBe(2);

    for (const session of [gm, player]) {
      expect(moduleErrors(session), 'erreurs du module').toEqual([]);
    }
  } finally {
    await toggleTestModule([gm.page, page], false);
    await restore(gm.page);
  }
});

test('libWrapper : installé, il porte les enrobages du module', async ({ gm }) => {
  const state = await gm.page.evaluate(() => {
    const wrapped = (prototype: any, name: string) =>
      !!(Object.getOwnPropertyDescriptor(prototype, name)?.get as any)?._lib_wrapper;
    const d20 = CONFIG.Dice.rolls.find((type: any) => 'hasRolledOpportunity' in type.prototype);
    return {
      installed: !!game.modules.get('lib-wrapper')?.active,
      wrapped: [
        wrapped(CONFIG.ChatMessage.documentClass.prototype, 'renderHTML'),
        wrapped(CONFIG.ChatMessage.documentClass.prototype, 'visible'),
        wrapped(CONFIG.Actor.documentClass.prototype, 'temporaryEffects'),
        wrapped(d20!.prototype, 'total'),
        wrapped(d20!.prototype, 'getHTML'),
      ],
    };
  });
  expect(state.installed).toBe(!!process.env.E2E_LIBWRAPPER);
  expect(state.wrapped).toEqual(Array(5).fill(state.installed));
  expect(moduleErrors(gm), 'erreurs du module').toEqual([]);
});

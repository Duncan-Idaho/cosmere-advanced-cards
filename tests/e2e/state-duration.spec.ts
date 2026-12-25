// Durée des états (#141) : en Foundry 14, le joueur pose un état par le bouton de la carte du pouvoir, sur un adversaire
// qu'il ne possède pas ; l'état finit au moment choisi et un seul message l'écrit. En Foundry 13, pas de bouton.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openChat } from './gestures';
import { nextRound, rulesSettled, startCombat, takeTurn } from './rules';
import { MODULE_ID, SYSTEM, WORLD } from './world';

const V14 = process.env.E2E_GENERATION === '14';
const FOE = WORLD.adversary;
const POWER = 'cac-entrave';

/** Ce que fait le pouvoir d'essai, inscrit au catalogue du socle chez chacun. */
const register = (page: Page) =>
  page.evaluate(
    ({ id, power }) => {
      game.modules.get(id).api.catalog.register('cac-essai', {
        [power]: { applies: [{ status: 'slowed', target: 'targets', on: 'use' }] },
      });
    },
    { id: SYSTEM, power: POWER },
  );

/** Le joueur vise l'adversaire et utilise le pouvoir ; rend la carte du pouvoir. */
async function use(player: Page): Promise<string> {
  return player.evaluate(
    async ({ name, foe, power }) => {
      const actor = game.actors.getName(name);
      const [item] = await actor.createEmbeddedDocuments('Item', [
        {
          name: 'Entrave d’essai',
          type: 'action',
          system: { id: power, activation: { type: 'utility' } },
        },
      ]);
      for (const token of canvas.tokens.placeables) {
        token.setTarget(token.name === foe, { releaseOthers: false });
      }
      await actor.useItem(item, { configurable: false, shouldConsume: false });
      for (const token of canvas.tokens.placeables) {
        token.setTarget(false, { releaseOthers: false });
      }
      // La carte du pouvoir, pas celle de la règle du socle qui la suit.
      const card = () =>
        game.messages.contents.find(
          (message: any) => message.flags['cosmere-rpg']?.message?.item === item.uuid,
        );
      while (!card()) await new Promise((done) => setTimeout(done, 50));
      return card().id as string;
    },
    { name: WORLD.character, foe: FOE, power: POWER },
  );
}

const card = (page: Page, id: string) =>
  page.locator(`#chat .chat-log li.chat-message[data-message-id="${id}"]`);

const states = (page: Page, name: string = FOE) =>
  page.evaluate((name) => [...game.actors.getName(name).statuses].sort() as string[], name);

const endMessages = (page: Page) =>
  page.evaluate(
    (id) =>
      game.messages.contents
        .filter((message: any) => message.flags[id]?.stateEnd)
        .map((message: any) => message.id as string),
    MODULE_ID,
  );

test('Foundry 14 : le bouton pose jusqu’à la fin du prochain tour de la cible, un seul message l’écrit', async ({
  gm,
  player,
}) => {
  test.skip(!V14, 'durées comptées : Foundry 14');
  await register(gm.page);
  await register(player.page);
  await startCombat(gm.page, [WORLD.character, FOE]);
  await takeTurn(gm.page, WORLD.character);
  await rulesSettled(gm.page, player.page);
  await openChat(player.page);

  const id = await use(player.page);
  const button = card(player.page, id).locator('button.cac-duration');
  await expect(button).toHaveText([/Slowed: duration…/]);
  await button.click();
  const dialog = player.page.locator('.cac-ask-duration');
  await dialog.locator('select').selectOption('targetEnd');
  await player.page.locator('button[data-action="place"]').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => states(gm.page)).toEqual(['slowed']);
  // La carte de la règle en manuel ne propose plus de le poser une seconde fois, sans fin.
  const rule = player.page.locator('#chat .chat-log button.cac-rule-run').last();
  await expect(rule).toBeDisabled();

  await takeTurn(gm.page, FOE);
  await rulesSettled(gm.page, player.page);
  expect(await states(player.page)).toEqual(['slowed']);
  expect(await endMessages(gm.page)).toEqual([]);

  await nextRound(gm.page);
  await rulesSettled(gm.page, player.page);
  await expect.poll(() => states(player.page)).toEqual([]);
  await expect.poll(() => endMessages(player.page)).toHaveLength(1);
  await settled(gm.page, player.page);
  const ended = await endMessages(player.page);
  expect(ended).toHaveLength(1);

  // Annulé : l'état revient, sans durée, et le bouton se grise.
  await openChat(gm.page);
  const undo = card(gm.page, ended[0]!).locator('button.cac-state-undo');
  await expect(card(gm.page, ended[0]!)).toContainText(FOE);
  await undo.click();
  await expect.poll(() => states(player.page)).toEqual(['slowed']);
  await expect(undo).toBeDisabled();
});

test('Foundry 13 : pas de bouton de durée', async ({ gm, player }) => {
  test.skip(V14, 'Foundry 13');
  await register(player.page);
  await openChat(player.page);
  const id = await use(player.page);
  await expect(card(player.page, id)).toBeVisible();
  await settled(player.page, gm.page);
  await expect(card(player.page, id).locator('button.cac-duration')).toHaveCount(0);
});

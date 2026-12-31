// Brace (#99, #137), par les gestes du joueur : l'action utilisée depuis la fiche, puis en manuel le bouton de la carte, en
// auto rien, pose Braced avec le rappel du couvert ; déplacer le jeton y met fin. Avec Prone, le rappel dit « sans
// couvert ». Contre plusieurs cibles, une seule Braced suffit à pénaliser l'attaque.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openChat, openSheet, useFromSheet, chatCard } from './gestures';
import { rulesSettled, setAutomation } from './rules';
import { WORLD } from './world';

const braced = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).statuses.has('braced') as boolean,
    WORLD.character,
  );

async function braceFromSheet(page: Page): Promise<void> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  const before = await page.evaluate(() => game.messages.size as number);
  await sheet
    .locator('app-actor-actions-list-entry li.item', {
      has: page.locator('.name', { hasText: 'Brace' }),
    })
    .locator('[data-action="use-item"]')
    .click();
  const consume = page.locator('.item-consume [data-action="continue"]');
  if (await consume.isVisible({ timeout: 3000 }).catch(() => false)) await consume.click();
  await expect
    .poll(() => page.evaluate(() => game.messages.size as number))
    .toBeGreaterThan(before);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

const giveBrace = (gm: Page) =>
  gm.evaluate(async (name) => {
    const pack = game.packs.get('cosmere-rpg.actions');
    const entry = (await pack.getIndex()).find((item: any) => item.name === 'Brace');
    const action = (await pack.getDocument(entry._id)).toObject();
    await game.actors.getName(name).createEmbeddedDocuments('Item', [action]);
  }, WORLD.character);

test('Brace en manuel : la carte propose Braced, et le rappel est déjà dit', async ({
  gm,
  player,
}) => {
  await giveBrace(gm.page);
  await braceFromSheet(player.page);
  await openChat(player.page);
  const card = player.page.locator('#chat .chat-log .cac-rule-card');
  await expect(card).toContainText('cover within 5 feet');
  await rulesSettled(gm.page, player.page);
  expect(await braced(player.page)).toBe(false);
  await card.locator('button.cac-rule-run').click();
  await expect.poll(() => braced(gm.page)).toBe(true);
  await expect(card).toHaveCount(1);
  await expect(card.locator('button.cac-rule-run')).toHaveCount(0);
  await expect(card.locator('.cac-rule-placed')).toContainText('Braced');
  await card.locator('button.cac-rule-undo').click();
  await expect.poll(() => braced(gm.page)).toBe(false);
  await expect(card.locator('button.cac-rule-undo')).toBeDisabled();
});

test('Brace en auto : état Braced, rappel de couvert, fin au déplacement ; Prone sans couvert', async ({
  gm,
  player,
}) => {
  await setAutomation(gm.page, 'auto');
  await giveBrace(gm.page);

  await braceFromSheet(player.page);
  await expect.poll(() => braced(player.page)).toBe(true);
  await openChat(player.page);
  const cards = player.page.locator('#chat .chat-log .cac-rule-card');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('cover within 5 feet');

  // Le déplacement du jeton, par le client du joueur : un glissé à la souris n'est pas fiable sur ce banc.
  await player.page.evaluate(async (name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    await token.document.update({ x: token.document.x + canvas.grid.size });
  }, WORLD.character);
  await expect.poll(() => braced(player.page)).toBe(false);

  await gm.page.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('prone', { active: true }),
    WORLD.character,
  );
  await expect
    .poll(() =>
      player.page.evaluate(
        (name) => game.actors.getName(name).statuses.has('prone') as boolean,
        WORLD.character,
      ),
    )
    .toBe(true);
  await braceFromSheet(player.page);
  await expect(cards.last()).toContainText('(Prone)');
});

test('une cible Braced sur deux : désavantage d’office, le premier dé et la cible se lisent sur la carte', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate(async (names) => {
    await game.actors.getName(names.adversary).toggleStatusEffect('braced', { active: true });
    await game.actors.getName(names.character).createEmbeddedDocuments('Item', [
      {
        name: 'Griffe d’essai',
        type: 'action',
        system: {
          id: 'cac-test-claw',
          activation: { type: 'skill_test' },
          skillTest: { skill: 'ath', attribute: 'str' },
          damage: { formula: '1d6', type: 'keen' },
        },
      },
    ]);
  }, WORLD);
  await expect
    .poll(() =>
      player.page.evaluate(
        (name) => game.actors.getName(name).statuses.has('braced') as boolean,
        WORLD.adversary,
      ),
    )
    .toBe(true);
  await player.page.evaluate(
    (names) => {
      for (const token of canvas.tokens.placeables) {
        token.setTarget(names.includes(token.name), { releaseOthers: false });
      }
      // Le premier dé est haut, le second bas.
      const values = [0.2, 0.8];
      CONFIG.Dice.randomUniform = () => values.shift() ?? 0.5;
    },
    [WORLD.adversary, WORLD.ally],
  );

  const id = await useFromSheet(player.page, 'Griffe d’essai');
  for (const { page } of [player, gm]) {
    await openChat(page);
    const card = chatCard(page, id);
    const lines = card.locator('.cac-roll-source');
    await expect(lines.filter({ hasText: 'disadvantage on the d20' })).toContainText('Braced');
    await expect(lines.filter({ hasText: WORLD.adversary })).toHaveCount(1);
    const roll = await page.evaluate((id) => {
      const [roll] = game.messages.get(id).rolls;
      const [first, second] = roll.dice[0].results;
      return {
        first: first.result as number,
        second: second.result as number,
        kept: second.active as boolean,
        total: roll.total as number,
      };
    }, id);
    expect(roll.kept).toBe(true);
    expect(roll.first).toBeGreaterThan(roll.second);
    await expect(lines.filter({ hasText: /^First d20 rolled/ })).toContainText(
      `${roll.first}, for a total of ${roll.total - roll.second + roll.first}`,
    );
    // Les dés de la carte, dans l'ordre du lancer.
    const dice = card.locator('.chat-card-section.skill .dice-tooltip .die.d20');
    await expect(dice).toHaveText([String(roll.first), String(roll.second)]);
  }
  await player.page.screenshot({ path: 'test-results/braced-partiel.png' });
});

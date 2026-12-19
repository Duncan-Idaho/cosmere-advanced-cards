// Jet d'effet de blessure, par le geste du joueur : jet de blessure depuis la fiche, « Jet d'effet » sur la carte,
// puis pose de l'état. Les dés sont forcés chez le joueur, pour que le tirage soit connu.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, tokenPoint } from './gestures';
import { WORLD } from './world';

/** Chaque dé à N faces rend `ceil((1 - u) × N)`. */
const forceDice = (page: Page, u: number) =>
  page.evaluate((u) => {
    CONFIG.Dice.randomUniform = () => u;
  }, u);

const exhaustion = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return actor.appliedEffects
      .filter((effect: any) => effect.statuses.has('exhausted'))
      .map((effect: any) => effect.stacks as number);
  }, WORLD.character);

const lastId = (page: Page, count: number) =>
  expect
    .poll(() => page.evaluate(() => game.messages.size as number))
    .toBe(count)
    .then(() => page.evaluate(() => game.messages.contents.at(-1).id as string));

test('un joueur lance l’effet d’une blessure puis pose l’état', async ({ gm, player }) => {
  const { page } = player;
  const random = await page.evaluateHandle(() => CONFIG.Dice.randomUniform);
  try {
    // Un niveau déjà présent : le résultat doit s'y ajouter.
    await gm.page.evaluate(async (name) => {
      await game.actors.getName(name).toggleStatusEffect('exhausted', { active: true });
    }, WORLD.character);
    await expect.poll(() => exhaustion(page)).toEqual([1]);

    const count = await page.evaluate(() => game.messages.size as number);
    const { x, y } = await tokenPoint(page, WORLD.character);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.dblclick(x, y);
    const sheet = page.locator('.application.sheet.actor');
    await expect(sheet).toBeVisible();
    // 20 au jet de blessure : pas la mort.
    await forceDice(page, 0.01);
    await sheet.locator('[data-action="roll-injury"]:visible').first().click();
    const injury = await lastId(page, count + 1);
    await sheet.locator('[data-action="close"]').click();
    await expect(sheet).toHaveCount(0);

    await openChat(page);
    const roll = page.locator(`#chat [data-message-id="${injury}"] .cac-injury-roll`);
    await expect(roll).toBeVisible();
    // 3 au d8 : Exhausted, deux niveaux.
    await forceDice(page, 0.65);
    await roll.click();
    const effect = await lastId(page, count + 2);
    // Utilisable une fois.
    await expect(roll).toHaveCount(0);

    // Le MJ voit le résultat et peut le poser ; le joueur le fait.
    await openChat(gm.page);
    await expect(
      gm.page.locator(`#chat [data-message-id="${effect}"] .cac-injury-apply`),
    ).toBeVisible();
    const card = page.locator(`#chat [data-message-id="${effect}"]`);
    await card.locator('.cac-injury-apply').click();
    await expect.poll(() => exhaustion(page)).toEqual([3]);
    await expect(card.locator('.cac-injury-applied')).toBeVisible();
    await expect(card.locator('.cac-injury-apply')).toHaveCount(0);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await page.evaluate((original) => {
      CONFIG.Dice.randomUniform = original;
    }, random);
    await gm.page.evaluate(async (name) => {
      await ChatMessage.deleteDocuments([], { deleteAll: true });
      const actor = game.actors.getName(name);
      await actor.deleteEmbeddedDocuments(
        'ActiveEffect',
        actor.effects.map((effect: any) => effect.id),
      );
    }, WORLD.character);
  }
});

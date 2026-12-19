// Relance du dé d'intrigue (#35), par le geste du joueur : jet avec dé d'intrigue, icône au survol dans le total, la même carte
// suit le nouveau résultat chez le joueur et chez le MJ. Le hasard est fixé pour savoir ce que le jet produit.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, rollSkillFromSheet, target } from './gestures';
import { WORLD } from './world';

/** Fixe les dés d'un client : près de 0, la face haute ; près de 1, la face basse. */
const fixDice = (page: Page, uniform: number) =>
  page.evaluate((value) => {
    const dice = (window as any).CONFIG.Dice;
    (window as any).cacRandom ??= dice.randomUniform;
    dice.randomUniform = () => value;
  }, uniform);

/** Ce que le message contient : total, d20 et résultats du dé d'intrigue. */
const rolled = (page: Page, messageId: string) =>
  page.evaluate((id) => {
    const message = game.messages.get(id);
    const roll = message.rolls[0];
    const plot = roll.dice.find((die: any) => die.isPlotDie);
    return {
      total: roll.total as number,
      d20: (roll.dice.find((die: any) => die.faces === 20)?.total ?? null) as number | null,
      plot: plot.results.map((r: any) => [r.result, r.active]) as [number, boolean][],
      messages: game.messages.size as number,
    };
  }, messageId);

const card = (page: Page, messageId: string) =>
  page.locator(`#chat [data-message-id="${messageId}"]`);

const focusAmounts = (page: Page, messageId: string) =>
  card(page, messageId)
    .locator('[data-cac-focus]')
    .evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.cacFocus));

/** L'icône n'est cliquable qu'au survol de la carte, comme au joueur. */
async function rerollClick(page: Page, messageId: string): Promise<void> {
  await card(page, messageId).locator('.message-content').hover();
  await card(page, messageId).locator('button.cac-reroll-plot').click();
}

async function say(page: Page, command: string): Promise<string> {
  await openChat(page);
  const before = await page.evaluate(() => game.messages.size as number);
  const input = page.locator('#chat-message');
  await input.fill(command);
  await input.press('Enter');
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  return page.evaluate(() => game.messages.contents.at(-1).id as string);
}

async function restore(gm: Page, player: Page): Promise<void> {
  for (const page of [gm, player]) {
    await page.evaluate(() => {
      const dice = (window as any).CONFIG.Dice;
      if ((window as any).cacRandom) dice.randomUniform = (window as any).cacRandom;
    });
  }
  await player.evaluate(() => {
    for (const token of [...game.user.targets]) {
      (token as any).setTarget(false, { releaseOthers: false });
    }
    for (const app of foundry.applications.instances.values()) {
      if (app.element?.matches('.roll-configuration, .sheet, dialog')) void app.close();
    }
  });
  await gm.evaluate(() => ChatMessage.deleteDocuments([], { deleteAll: true }));
}

test('test avec dé d’intrigue : seul le dé change, la carte et ses boutons suivent', async ({
  gm,
  player,
}) => {
  try {
    await fixDice(player.page, 0.5);
    await target(player.page, WORLD.adversary);
    const id = await rollSkillFromSheet(player.page, { raiseStakes: true });
    await openChat(player.page);
    const before = await rolled(player.page, id);
    expect(before.plot).toEqual([[3, true]]);
    expect(await focusAmounts(player.page, id)).toEqual(['-1', '-2', '-4']);

    // Complication : le bonus s'ajoute au total, le d20 reste, même quand un autre d20 serait tiré.
    await fixDice(player.page, 0.99);
    const button = card(player.page, id).locator('button.cac-reroll-plot');
    // Visible au survol seulement, à droite de l'avantage du d20 qui se décale.
    await player.page.mouse.move(0, 0);
    await expect(button).toHaveCSS('opacity', '0');
    await card(player.page, id).locator('.message-content').hover();
    await expect(button).toHaveCSS('opacity', '1');
    const advantage = card(player.page, id).locator('.overlay-d20 [data-state="kh"]');
    await expect(advantage).toBeVisible();
    const [left, right] = [await advantage.boundingBox(), await button.boundingBox()];
    expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
    if (process.env.CAC_SHOT) {
      await card(player.page, id).screenshot({ path: process.env.CAC_SHOT });
    }
    await button.click();
    await expect.poll(async () => (await rolled(gm.page, id)).plot.length).toBe(2);
    const complication = await rolled(gm.page, id);
    expect(complication).toEqual({
      ...before,
      total: before.total + 2,
      plot: [
        [1, true],
        [3, false],
      ],
    });
    const total = card(player.page, id).locator('.dice-roll-d20 .dice-total');
    await expect(total).toHaveClass(/complication/);
    await expect(total).toContainText(String(before.total + 2));
    expect(await focusAmounts(player.page, id)).toEqual(['-1', '-2', '-4']);

    // Opportunité : relancée par le MJ, +1 apparaît, le bonus disparaît, l'ancien reste affiché relancé.
    await openChat(gm.page);
    await fixDice(gm.page, 0.01);
    await rerollClick(gm.page, id);
    await expect.poll(async () => (await rolled(player.page, id)).plot.length).toBe(3);
    expect((await rolled(player.page, id)).total).toBe(before.total);
    await expect(total).toHaveClass(/opportunity/);
    await expect.poll(() => focusAmounts(player.page, id)).toEqual(['1', '-1', '-2', '-4']);
    await card(player.page, id).locator('.dice-roll').click();
    await expect(card(player.page, id).locator('.dice-rolls li.rerolled')).toHaveCount(2);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('dé d’intrigue seul ; pas de bouton sur le jet d’un autre', async ({ gm, player }) => {
  try {
    await fixDice(player.page, 0.99);
    const id = await say(player.page, '/r 1dp');
    expect((await rolled(player.page, id)).total).toBe(2);
    await fixDice(player.page, 0.01);
    await rerollClick(player.page, id);
    await expect.poll(async () => (await rolled(gm.page, id)).total).toBe(0);
    await expect.poll(() => focusAmounts(player.page, id)).toEqual(['1']);

    const other = await say(gm.page, '/r 1dp');
    await openChat(player.page);
    await expect(card(player.page, other).locator('.dice-roll')).toBeVisible();
    await expect(card(player.page, other).locator('button.cac-reroll-plot')).toHaveCount(0);
    await expect(card(gm.page, other).locator('button.cac-reroll-plot')).toHaveCount(1);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

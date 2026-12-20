// *Determined* (#68), par le geste du joueur : test depuis la fiche avec l'état, bouton sur la carte, puis opportunité
// visible chez le joueur et le MJ, état retiré, +1 focus, plus de bouton.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, rollSkillFromSheet } from './gestures';
import { WORLD } from './world';

const card = (page: Page, messageId: string) =>
  page.locator(`#chat [data-message-id="${messageId}"]`);

const determined = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).statuses.has('determined') as boolean,
    WORLD.character,
  );

/** Dés au milieu : ni opportunité ni complication. */
const fixDice = (page: Page) =>
  page.evaluate(() => {
    const dice = (window as any).CONFIG.Dice;
    (window as any).cacRandom ??= dice.randomUniform;
    dice.randomUniform = () => 0.5;
  });

test('Determined : le clic ajoute une opportunité et retire l’état', async ({ gm, player }) => {
  try {
    await gm.page.evaluate(
      (name) => game.actors.getName(name).toggleStatusEffect('determined', { active: true }),
      WORLD.character,
    );
    await expect.poll(() => determined(player.page)).toBe(true);
    await fixDice(player.page);
    const id = await rollSkillFromSheet(player.page);
    await openChat(player.page);
    await openChat(gm.page);

    const button = card(player.page, id).locator('button[data-cac-determined]');
    await expect(button).toBeVisible();
    await expect(card(gm.page, id).locator('button[data-cac-determined]')).toBeVisible();
    await expect(card(player.page, id).locator('[data-cac-focus="1"]')).toHaveCount(0);
    if (process.env.CAC_SHOT) {
      await card(player.page, id).screenshot({ path: `${process.env.CAC_SHOT}-avant.png` });
    }
    await button.click();

    for (const page of [player.page, gm.page]) {
      await expect(card(page, id).locator('.dice-total .cosmere-icon.opportunity')).toBeVisible();
      await expect(card(page, id).locator('.dice-total.opportunity')).toHaveCount(1);
      await expect(card(page, id).locator('[data-cac-focus="1"]')).toBeVisible();
      await expect(card(page, id).locator('button[data-cac-determined]')).toHaveCount(0);
      await expect(card(page, id).locator('.cac-roll-source')).toHaveCount(1);
    }
    await expect.poll(() => determined(gm.page)).toBe(false);
    if (process.env.CAC_SHOT) {
      await player.page.mouse.move(0, 0);
      await expect(player.page.locator('#tooltip.active')).toHaveCount(0);
      await card(player.page, id).screenshot({ path: `${process.env.CAC_SHOT}-apres.png` });
    }

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await player.page.evaluate(() => {
      const dice = (window as any).CONFIG.Dice;
      if ((window as any).cacRandom) dice.randomUniform = (window as any).cacRandom;
    });
    await gm.page.evaluate(async (name) => {
      await game.actors.getName(name).toggleStatusEffect('determined', { active: false });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    }, WORLD.character);
  }
});

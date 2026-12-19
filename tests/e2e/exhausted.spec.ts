// Pénalité d'Exhausted (#66), par les gestes du joueur : compétence cliquée sur la fiche, avec la fenêtre de jet ou avec
// la touche qui la saute, puis l'icône de la carte qui ajoute un d20.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, openSheet, rollSkillFromSheet } from './gestures';
import { WORLD } from './world';

async function exhaust(gm: Page, player: Page, level: number): Promise<void> {
  await gm.evaluate(
    async ({ name, level }) => {
      const actor = game.actors.getName(name);
      await actor.toggleStatusEffect('exhausted', { active: true });
      const effect = actor.appliedEffects.find((effect: any) => effect.statuses.has('exhausted'));
      await effect.update({ 'system.stacks': level });
    },
    { name: WORLD.character, level },
  );
  await expect
    .poll(() =>
      player.evaluate(
        (name) =>
          game.actors
            .getName(name)
            .appliedEffects.filter((effect: any) => effect.statuses.has('exhausted'))
            .map((effect: any) => effect.system.stacks as number),
        WORLD.character,
      ),
    )
    .toEqual([level]);
}

async function restore(gm: Page, player: Page): Promise<void> {
  await player.keyboard.up('Alt');
  await player.evaluate(() => {
    for (const app of foundry.applications.instances.values()) {
      if (app.element?.matches('.roll-configuration, .sheet')) void app.close();
    }
  });
  await gm.evaluate(async (name) => {
    await game.actors.getName(name).toggleStatusEffect('exhausted', { active: false });
    await ChatMessage.deleteDocuments([], { deleteAll: true });
  }, WORLD.character);
}

/** Clique la compétence sur la fiche, `confirm` valide la fenêtre s'il y en a une ; rend la carte arrivée. */
async function rollSkill(page: Page, confirm: (sheet: Locator) => Promise<void>): Promise<string> {
  const sheet = await openSheet(page);
  const before = await page.evaluate(() => game.messages.size as number);
  await confirm(sheet);
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  const id = await page.evaluate(() => game.messages.contents.at(-1).id as string);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

const clickSkill = (sheet: Locator) =>
  sheet.locator('li.skill[data-id="agi"] [data-action="roll-skill"]').first().click();

/** Le total du premier jet, et ce qu'il serait sans pénalité (d20 gardé et modificateur). */
const rollOf = (page: Page, id: string) =>
  page.evaluate((id) => {
    const roll = game.messages.get(id).rolls[0];
    return {
      total: roll.total as number,
      unpenalized: (roll.dice[0].total + roll.terms[2].total) as number,
      formula: roll.formula as string,
    };
  }, id);

async function card(page: Page, id: string): Promise<Locator> {
  await openChat(page);
  return page.locator(`#chat [data-message-id="${id}"]`);
}

test('avec la fenêtre : case cochée d’avance, terme au jet, ligne sur la carte ; décochable', async ({
  gm,
  player,
}) => {
  try {
    await exhaust(gm.page, player.page, 2);
    const dialog = player.page.locator('dialog.roll-configuration');
    const box = dialog.locator('.cac-penalty');

    for (const kept of [true, false]) {
      const id = await rollSkill(player.page, async (sheet) => {
        await clickSkill(sheet);
        await expect(box).toBeChecked();
        await expect(dialog.locator('.cac-roll-note')).toContainText('Exhausted');
        if (!kept) await box.uncheck();
        await dialog.locator('[data-action="submit"]').click();
      });

      const { total, unpenalized, formula } = await rollOf(player.page, id);
      expect(total).toBe(kept ? Math.max(0, unpenalized - 2) : unpenalized);
      expect(formula.includes('- 2[Exhausted]')).toBe(kept);
      for (const session of [gm, player]) {
        const message = await card(session.page, id);
        await expect(message.locator('.cac-roll-source')).toHaveCount(kept ? 1 : 0);
        await expect(message.locator('.dice-roll-d20 .dice-total').first()).toContainText(
          String(total),
        );
      }
    }

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('sans fenêtre : jamais sous 0, même après le d20 ajouté depuis la carte', async ({
  gm,
  player,
}) => {
  try {
    await exhaust(gm.page, player.page, 40);
    const id = await rollSkill(player.page, async (sheet) => {
      await player.page.keyboard.down('Alt');
      await clickSkill(sheet);
      await player.page.keyboard.up('Alt');
    });
    await expect(player.page.locator('dialog.roll-configuration')).toHaveCount(0);

    for (const session of [gm, player]) {
      expect((await rollOf(session.page, id)).total).toBe(0);
      const message = await card(session.page, id);
      await expect(message.locator('.cac-roll-source')).toContainText('40');
      await expect(message.locator('.dice-roll-d20 .dice-total')).toHaveText('0');
    }

    const message = await card(player.page, id);
    await message.locator('.dice-roll-d20 .dice-total').hover();
    await message.locator('.dice-roll-d20 [data-action="retro"][data-state="kh"]').click();
    for (const session of [gm, player]) {
      await expect(
        (await card(session.page, id)).locator('.dice-roll-d20 .dice-total'),
      ).toHaveCount(2);
      for (const total of await (
        await card(session.page, id)
      )
        .locator('.dice-roll-d20 .dice-total')
        .all()) {
        await expect(total).toHaveText('0');
      }
      expect((await rollOf(session.page, id)).total).toBe(0);
    }

    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('dé d’intrigue relancé : toujours pas sous 0', async ({ gm, player }) => {
  try {
    await exhaust(gm.page, player.page, 40);
    const id = await rollSkillFromSheet(player.page, { raiseStakes: true });
    const message = await card(player.page, id);
    await message.locator('.message-content').hover();
    await message.locator('button.cac-reroll-plot').click();
    for (const session of [gm, player]) {
      await expect
        .poll(() =>
          session.page.evaluate(
            (id) =>
              game.messages.get(id).rolls[0].dice.find((die: any) => die.isPlotDie).results.length,
            id,
          ),
        )
        .toBe(2);
      expect((await rollOf(session.page, id)).total).toBe(0);
      await expect((await card(session.page, id)).locator('.dice-roll-d20 .dice-total')).toHaveText(
        '0',
      );
    }
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

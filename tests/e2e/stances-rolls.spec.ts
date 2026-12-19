// Jets en posture (#37), par les gestes du joueur : compétence cliquée sur la fiche, avec la fenêtre de jet ou avec la
// touche qui la saute, et attaque depuis la fiche. La posture est posée comme le système la garde (le geste qui la
// prend est essayé par `stances.spec.ts`).
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, tokenPoint } from './gestures';
import { MODULE_ID, WORLD } from './world';

async function takeStance(gm: Page, player: Page, stance: string): Promise<void> {
  await gm.evaluate(
    ({ name, stance }) => game.actors.getName(name).setFlag('cosmere-rpg', 'mode.stance', stance),
    { name: WORLD.character, stance },
  );
  await expect
    .poll(() =>
      player.evaluate(
        (name) => game.actors.getName(name).getFlag('cosmere-rpg', 'mode.stance'),
        WORLD.character,
      ),
    )
    .toBe(stance);
}

async function restore(gm: Page, player: Page): Promise<void> {
  await player.keyboard.up('Alt');
  await player.evaluate(() => {
    const dice = (window as any).CONFIG.Dice;
    if ((window as any).cacRandom) dice.randomUniform = (window as any).cacRandom;
    for (const app of foundry.applications.instances.values()) {
      if (app.element?.matches('.roll-configuration, .item-consume, .sheet')) void app.close();
    }
  });
  await gm.evaluate(
    async ({ id, name }) => {
      await game.settings.set(id, 'stancesRolls', true);
      const actor = game.actors.getName(name);
      await actor.unsetFlag('cosmere-rpg', 'mode.stance');
      await actor.deleteEmbeddedDocuments(
        'Item',
        actor.items.map((item: any) => item.id),
      );
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { id: MODULE_ID, name: WORLD.character },
  );
}

const messageCount = (page: Page) => page.evaluate(() => game.messages.size as number);

async function openSheet(page: Page): Promise<Locator> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();
  return sheet;
}

/** L'identifiant de la carte arrivée après `before`, la fiche fermée. */
async function newCard(page: Page, sheet: Locator, before: number): Promise<string> {
  await expect.poll(() => messageCount(page)).toBe(before + 1);
  const id = await page.evaluate(() => game.messages.contents.at(-1).id as string);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

const clickSkill = (sheet: Locator, skill: string) =>
  sheet.locator(`li.skill[data-id="${skill}"] [data-action="roll-skill"]`).first().click();

/** Ce que porte le premier jet de la carte. */
const rollOf = (page: Page, id: string) =>
  page.evaluate((id) => {
    const roll = game.messages.get(id).rolls[0];
    return {
      mode: roll.options.advantageMode as string,
      opportunity: roll.options.opportunity as number | undefined,
      d20s: roll.dice[0].results.length as number,
    };
  }, id);

async function cardLines(page: Page, id: string): Promise<Locator> {
  await openChat(page);
  return page.locator(`#chat [data-message-id="${id}"] .cac-stance-card`);
}

test('compétence avec la fenêtre : avantage prérempli, expliqué, retirable', async ({
  gm,
  player,
}) => {
  try {
    await takeStance(gm.page, player.page, 'flamestance');
    const dialog = player.page.locator('dialog.roll-configuration');
    const die = dialog.locator('.roll-config.test .roll.die');

    for (const removed of [false, true]) {
      const sheet = await openSheet(player.page);
      const before = await messageCount(player.page);
      await clickSkill(sheet, 'inm');
      await expect(die).toHaveClass(/(^| )advantage( |$)/);
      await expect(dialog.locator('.cac-stance-note')).toContainText('flamestance');
      if (removed) {
        await die.click();
        await expect(die).toHaveClass(/(^| )none( |$)/);
      }
      await dialog.locator('[data-action="submit"]').click();
      const id = await newCard(player.page, sheet, before);

      expect(await rollOf(player.page, id)).toMatchObject(
        removed ? { mode: 'none', d20s: 1 } : { mode: 'advantage', d20s: 2 },
      );
      for (const session of [gm, player]) {
        await expect(await cardLines(session.page, id)).toHaveCount(removed ? 0 : 1);
      }
    }

    // Clic droit : le désavantage annule l'avantage de la posture.
    const sheet = await openSheet(player.page);
    const before = await messageCount(player.page);
    await clickSkill(sheet, 'inm');
    await die.click({ button: 'right' });
    await expect(die).toHaveClass(/(^| )none( |$)/);
    await dialog.locator('[data-action="submit"]').click();
    const id = await newCard(player.page, sheet, before);
    expect(await rollOf(player.page, id)).toMatchObject({ mode: 'none', d20s: 1 });
    await expect(await cardLines(player.page, id)).toHaveCount(1);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('compétence sans fenêtre : avantage sur le jet ; rien si le réglage est coupé', async ({
  gm,
  player,
}) => {
  try {
    await takeStance(gm.page, player.page, 'windstance');
    for (const enabled of [true, false]) {
      await gm.page.evaluate(({ id, enabled }) => game.settings.set(id, 'stancesRolls', enabled), {
        id: MODULE_ID,
        enabled,
      });
      await expect
        .poll(() => player.page.evaluate((id) => game.settings.get(id, 'stancesRolls'), MODULE_ID))
        .toBe(enabled);

      const sheet = await openSheet(player.page);
      const before = await messageCount(player.page);
      await player.page.keyboard.down('Alt');
      await clickSkill(sheet, 'agi');
      await player.page.keyboard.up('Alt');
      const id = await newCard(player.page, sheet, before);

      await expect(player.page.locator('dialog.roll-configuration')).toHaveCount(0);
      expect(await rollOf(player.page, id)).toMatchObject(
        enabled ? { mode: 'advantage', d20s: 2 } : { mode: 'none', d20s: 1 },
      );
      await expect(await cardLines(player.page, id)).toHaveCount(enabled ? 1 : 0);
    }
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('attaque en Blood : opportunité dès 18', async ({ gm, player }) => {
  try {
    const action = await player.page.evaluate(async (name) => {
      const documents = await game.packs.get('cosmere-rpg.actions').getDocuments();
      const attack = documents.find(
        (item: any) => item.system.damage?.formula && item.system.activation,
      );
      await game.actors.getName(name).createEmbeddedDocuments('Item', [attack.toObject()]);
      return attack.name as string;
    }, WORLD.character);
    await takeStance(gm.page, player.page, 'bloodstance');
    // Le d20 tombe sur 18.
    await player.page.evaluate(() => {
      const dice = (window as any).CONFIG.Dice;
      (window as any).cacRandom ??= dice.randomUniform;
      dice.randomUniform = () => 0.12;
    });

    const sheet = await openSheet(player.page);
    await sheet.locator('nav [data-tab="actions"]').click();
    const before = await messageCount(player.page);
    await sheet
      .locator('app-actor-actions-list-entry li.item.usable', {
        has: player.page.locator('.name', { hasText: action }),
      })
      .locator('[data-action="use-item"]')
      .click();
    const consume = player.page.locator('.item-consume [data-action="continue"]');
    const dialog = player.page.locator('dialog.roll-configuration');
    await expect(consume.or(dialog).first()).toBeVisible();
    if (await consume.isVisible()) await consume.click();
    await expect(dialog.locator('.cac-opportunity')).toBeChecked();
    await dialog.locator('[data-action="submit"]').click();
    const id = await newCard(player.page, sheet, before);

    expect(await rollOf(player.page, id)).toMatchObject({ opportunity: 18, mode: 'none' });
    expect(
      await player.page.evaluate(
        (id) => game.messages.get(id).rolls[0].hasRolledOpportunity as boolean,
        id,
      ),
    ).toBe(true);
    await expect(await cardLines(player.page, id)).toContainText('18');
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

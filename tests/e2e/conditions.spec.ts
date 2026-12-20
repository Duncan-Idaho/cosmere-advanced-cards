// États sur les jets (#67), par les gestes du joueur : compétence cliquée sur la fiche, avec la fenêtre de jet ou avec
// la touche qui la saute, et *Strike* d'une arme contre une cible à terre.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, openSheet, target } from './gestures';
import { MODULE_ID, WORLD } from './world';

const WEAPON = 'Couteau d’essai';

/** Pose ou retire un état, et attend que le joueur le voie. */
async function setStatus(gm: Page, player: Page, name: string, status: string, active = true) {
  await gm.evaluate(
    async ({ name, status, active }) => {
      await game.actors.getName(name).toggleStatusEffect(status, { active });
    },
    { name, status, active },
  );
  await expect
    .poll(() =>
      player.evaluate(
        ({ name, status }) => game.actors.getName(name).statuses.has(status) as boolean,
        { name, status },
      ),
    )
    .toBe(active);
}

async function restore(gm: Page, player: Page): Promise<void> {
  await player.keyboard.up('Alt');
  await player.evaluate(() => {
    for (const app of foundry.applications.instances.values()) {
      if (app.element?.matches('.roll-configuration, .item-consume, .sheet')) void app.close();
    }
    for (const token of [...game.user.targets]) (token as any).setTarget(false);
  });
  await gm.evaluate(
    async ({ id, names }) => {
      await game.settings.set(id, 'conditions', true);
      for (const name of names) {
        const actor = game.actors.getName(name);
        for (const status of [...actor.statuses]) {
          await actor.toggleStatusEffect(status, { active: false });
        }
      }
      const character = game.actors.getName(names[0]);
      await character.deleteEmbeddedDocuments(
        'Item',
        character.items.map((item: any) => item.id),
      );
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { id: MODULE_ID, names: [WORLD.character, WORLD.adversary] },
  );
}

const messageCount = (page: Page) => page.evaluate(() => game.messages.size as number);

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

const rollOf = (page: Page, id: string) =>
  page.evaluate((id) => {
    const roll = game.messages.get(id).rolls[0];
    return {
      mode: roll.options.advantageMode as string,
      d20s: roll.dice[0].results.length as number,
    };
  }, id);

async function cardLines(page: Page, id: string): Promise<Locator> {
  await openChat(page);
  return page.locator(`#chat [data-message-id="${id}"] .cac-roll-source`);
}

test('Restrained avec la fenêtre : désavantage prérempli, gardé puis retiré', async ({
  gm,
  player,
}) => {
  try {
    await setStatus(gm.page, player.page, WORLD.character, 'restrained');
    const dialog = player.page.locator('dialog.roll-configuration');
    const die = dialog.locator('.roll-config.test .roll.die');

    for (const removed of [false, true]) {
      const sheet = await openSheet(player.page);
      const before = await messageCount(player.page);
      await clickSkill(sheet, 'inm');
      await expect(die).toHaveClass(/(^| )disadvantage( |$)/);
      await expect(dialog.locator('.cac-roll-note')).toContainText('Restrained');
      if (removed) {
        await die.click({ button: 'right' });
        await expect(die).toHaveClass(/(^| )none( |$)/);
      }
      await dialog.locator('[data-action="submit"]').click();
      const id = await newCard(player.page, sheet, before);

      expect(await rollOf(player.page, id)).toMatchObject(
        removed ? { mode: 'none', d20s: 1 } : { mode: 'disadvantage', d20s: 2 },
      );
      // Le rappel reste ; la ligne du désavantage seulement s'il est gardé.
      for (const session of [gm, player]) {
        await expect(await cardLines(session.page, id)).toHaveCount(removed ? 1 : 2);
      }
    }
    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('Empowered sans fenêtre : avantage sur le jet ; rien si le réglage est coupé', async ({
  gm,
  player,
}) => {
  try {
    await setStatus(gm.page, player.page, WORLD.character, 'empowered');
    for (const enabled of [true, false]) {
      await gm.page.evaluate(({ id, enabled }) => game.settings.set(id, 'conditions', enabled), {
        id: MODULE_ID,
        enabled,
      });
      await expect
        .poll(() => player.page.evaluate((id) => game.settings.get(id, 'conditions'), MODULE_ID))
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

/** Place le jeton (en pixels, cases de 100) et attend que le joueur le voie ; rend son ancienne abscisse. */
async function moveToken(gm: Page, player: Page, name: string, x: number): Promise<number> {
  const before = await gm.evaluate(
    async ({ name, x }) => {
      const token = game.scenes.active.tokens.getName(name);
      const previous = token.x as number;
      await token.update({ x }, { animate: false });
      return previous;
    },
    { name, x },
  );
  await expect
    .poll(() => player.evaluate((name) => game.scenes.active.tokens.getName(name).x, name))
    .toBe(x);
  return before;
}

test('cible à terre : avantage en mêlée au contact, message hors d’allonge', async ({
  gm,
  player,
}) => {
  let initial: number | undefined;
  try {
    await gm.page.evaluate(
      async ({ name, weapon }) => {
        await game.actors.getName(name).createEmbeddedDocuments('Item', [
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
      },
      { name: WORLD.character, weapon: WEAPON },
    );
    await setStatus(gm.page, player.page, WORLD.adversary, 'prone');

    const sheetAndDialog = async () => {
      const sheet = await openSheet(player.page);
      await sheet.locator('nav [data-tab="actions"]').click();
      await sheet
        .locator('app-actor-actions-list-entry li.item.usable', {
          has: player.page.locator('.name', { hasText: WEAPON }),
        })
        .locator('[data-action="use-item"]')
        .click();
      const consume = player.page.locator('.item-consume [data-action="continue"]');
      const dialog = player.page.locator('dialog.roll-configuration');
      await expect(consume.or(dialog).first()).toBeVisible();
      if (await consume.isVisible()) await consume.click();
      await expect(dialog).toBeVisible();
      return { sheet, dialog };
    };
    const die = '.roll-config.test .roll.die';

    // La cible du monde d'essai est à 25 pieds : un lancer.
    await target(player.page, WORLD.adversary);
    const far = await sheetAndDialog();
    await expect(far.dialog.locator(die)).toHaveClass(/(^| )none( |$)/);
    await expect(far.dialog.locator('.cac-roll-note')).toContainText('out of reach');
    await far.dialog.locator('[data-action="close"]').first().click();
    await expect(far.dialog).toHaveCount(0);
    await far.sheet.locator('[data-action="close"]').click();
    await expect(far.sheet).toHaveCount(0);

    initial = await moveToken(gm.page, player.page, WORLD.adversary, 800);
    const { sheet, dialog } = await sheetAndDialog();
    const before = await messageCount(player.page);
    await expect(dialog.locator(die)).toHaveClass(/(^| )advantage( |$)/);
    await expect(dialog.locator('.cac-roll-note')).toContainText('Prone');
    await dialog.locator('[data-action="submit"]').click();
    const id = await newCard(player.page, sheet, before);

    expect(await rollOf(player.page, id)).toMatchObject({ mode: 'advantage', d20s: 2 });
    await expect(await cardLines(player.page, id)).toContainText('Prone');
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    if (initial !== undefined) {
      await moveToken(gm.page, player.page, WORLD.adversary, initial);
    }
    await restore(gm.page, player.page);
  }
});

test('Focused : Dodge à 1 focus utilisée à 0 focus ; refusée si le réglage est coupé', async ({
  gm,
  player,
}) => {
  const consume = player.page.locator('.item-consume');
  try {
    // Dodge (`actions` du système).
    await gm.page.evaluate(async (name) => {
      const dodge = await game.packs.get('cosmere-rpg.actions').getDocument('6Vm9QIbIjDOeSCwq');
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [dodge.toObject()]);
      await actor.update({ 'system.resources.foc.value': 0 });
    }, WORLD.character);
    await setStatus(gm.page, player.page, WORLD.character, 'focused');

    for (const enabled of [true, false]) {
      await gm.page.evaluate(({ id, enabled }) => game.settings.set(id, 'conditions', enabled), {
        id: MODULE_ID,
        enabled,
      });
      await expect
        .poll(() => player.page.evaluate((id) => game.settings.get(id, 'conditions'), MODULE_ID))
        .toBe(enabled);

      const sheet = await openSheet(player.page);
      await sheet.locator('nav [data-tab="actions"]').click();
      const before = await messageCount(player.page);
      await sheet
        .locator('app-actor-actions-list-entry li.item.usable', {
          has: player.page.locator('.name', { hasText: 'Dodge' }),
        })
        .locator('[data-action="use-item"]')
        .click();
      await expect(consume).toContainText(enabled ? '0' : '1');
      await expect(consume.locator('.cac-cost-note')).toHaveCount(enabled ? 1 : 0);
      if (enabled) await expect(consume.locator('.cac-cost-note')).toContainText('Focused');
      await consume.locator('[data-action="continue"]').click();
      await expect(consume).toHaveCount(0);
      if (enabled) {
        await expect.poll(() => messageCount(player.page)).toBe(before + 1);
      } else {
        await player.page.waitForTimeout(1000);
        expect(await messageCount(player.page)).toBe(before);
      }
      await sheet.locator('[data-action="close"]').click();
      await expect(sheet).toHaveCount(0);
    }
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

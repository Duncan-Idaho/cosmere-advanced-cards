// États sur les jets (#67), par les gestes du joueur : compétence cliquée sur la fiche, avec la fenêtre de jet ou avec
// la touche qui la saute, et *Strike* d'une arme contre une cible à terre.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openChat, openSheet, target, chatCard } from './gestures';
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
  return chatCard(page, id).locator(`.cac-roll-source`);
}

test('Restrained avec la fenêtre : désavantage prérempli, gardé puis retiré', async ({
  gm,
  player,
}) => {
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
});

test('Empowered sans fenêtre : avantage sur le jet ; rien si le réglage est coupé', async ({
  gm,
  player,
}) => {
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

async function giveWeapon(gm: Page) {
  await gm.evaluate(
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
}

/** *Strike* de l'arme depuis la fiche ouverte, jusqu'à la fenêtre de jet. */
async function strikeDialog(page: Page, sheet: Locator) {
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: WEAPON }),
    })
    .locator('[data-action="use-item"]')
    .click();
  const consume = page.locator('.item-consume [data-action="continue"]');
  const dialog = page.locator('dialog.roll-configuration');
  await expect(consume.or(dialog).first()).toBeVisible();
  if (await consume.isVisible()) await consume.click();
  await expect(dialog).toBeVisible();
  return { sheet, dialog };
}

test('cible à terre : avantage en mêlée au contact, rien hors d’allonge', async ({
  gm,
  player,
}) => {
  await giveWeapon(gm.page);
  await setStatus(gm.page, player.page, WORLD.adversary, 'prone');

  const die = '.roll-config.test .roll.die';

  // La cible du monde d'essai est à 25 pieds : un lancer.
  await target(player.page, WORLD.adversary);
  const far = await strikeDialog(player.page, await openSheet(player.page));
  await expect(far.dialog.locator(die)).toHaveClass(/(^| )none( |$)/);
  await expect(far.dialog.locator('.cac-roll-note')).toHaveCount(0);
  await far.dialog.locator('[data-action="close"]').first().click();
  await expect(far.dialog).toHaveCount(0);
  await far.sheet.locator('[data-action="close"]').click();
  await expect(far.sheet).toHaveCount(0);

  await moveToken(gm.page, player.page, WORLD.adversary, 800);
  const { sheet, dialog } = await strikeDialog(player.page, await openSheet(player.page));
  const before = await messageCount(player.page);
  await expect(dialog.locator(die)).toHaveClass(/(^| )advantage( |$)/);
  await expect(dialog.locator('.cac-roll-note')).toContainText('Prone');
  await dialog.locator('[data-action="submit"]').click();
  const id = await newCard(player.page, sheet, before);

  expect(await rollOf(player.page, id)).toMatchObject({ mode: 'advantage', d20s: 2 });
  await expect(await cardLines(player.page, id)).toContainText('Prone');
});

test('attaquant sans jeton : tenu au contact de la cible à terre', async ({ gm, player }) => {
  await giveWeapon(gm.page);
  await setStatus(gm.page, player.page, WORLD.adversary, 'prone');
  const token = await gm.page.evaluate(async (name) => {
    const found = game.scenes.active.tokens.getName(name);
    const data = found.toObject();
    await found.delete();
    return data;
  }, WORLD.character);
  try {
    await target(player.page, WORLD.adversary);
    // Sans jeton à double-cliquer, la fiche s'ouvre comme depuis l'annuaire.
    await player.page.evaluate(
      (name) => game.actors.getName(name).sheet.render(true),
      WORLD.character,
    );
    const sheet = player.page.locator('.application.sheet.actor');
    await expect(sheet).toBeVisible();
    const { dialog } = await strikeDialog(player.page, sheet);
    await expect(dialog.locator('.roll-config.test .roll.die')).toHaveClass(/(^| )advantage( |$)/);
    await expect(dialog.locator('.cac-roll-note')).toContainText('Prone');
    await dialog.locator('[data-action="close"]').first().click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await gm.page.evaluate(
      (data) => game.scenes.active.createEmbeddedDocuments('Token', [data], { keepId: true }),
      token,
    );
  }
});

test('Focused : Dodge à 1 focus utilisée à 0 focus ; refusée si le réglage est coupé', async ({
  gm,
  player,
}) => {
  const consume = player.page.locator('.item-consume');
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
      await settled(player.page, gm.page);
      expect(await messageCount(player.page)).toBe(before);
    }
    await sheet.locator('[data-action="close"]').click();
    await expect(sheet).toHaveCount(0);
  }
});

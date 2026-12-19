// Postures (#36), par les gestes du joueur : la posture prise depuis la fiche, l'icône lue sur le jeton dessiné, le
// combat terminé par le MJ dans le suivi des combats. Le pack du système ne donne pas d'effet à ses postures : l'essai
// en pose un sur ses copies des talents.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { join, leave, moduleErrors } from './foundry';
import { openSidebarTab, tokenPoint } from './gestures';
import { MODULE_ID, WORLD } from './world';

const SECOND_GM = 'Second MJ d’essai';
const ICONS = { Flamestance: 'icons/svg/fire.svg', 'Vigilant Stance': 'icons/svg/eye.svg' };
/** Flamestance, Vigilant Stance, End Stance dans `cosmere-rpg.heroic-paths`. */
const ITEMS = ['9iwqXlfJWsySFuax', '8mJC2HnsN3OQ2J20', '5YECyD1AQaasZijK'];

async function prepare(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ name, ids, icons }) => {
      const pack = game.packs.get('cosmere-rpg.heroic-paths');
      const items = [];
      for (const id of ids) {
        const item = (await pack.getDocument(id)).toObject();
        if (item.name in icons) {
          const img = (icons as Record<string, string>)[item.name];
          item.effects = [{ name: item.name, img, disabled: true, transfer: true }];
        }
        items.push(item);
      }
      await game.actors.getName(name).createEmbeddedDocuments('Item', items);
    },
    { name: WORLD.character, ids: ITEMS, icons: ICONS },
  );
}

async function restore(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ id, name }) => {
      await game.settings.set(id, 'stances', true);
      await game.settings.set(id, 'stancesEndWithCombat', true);
      for (const combat of [...game.combats]) await combat.delete();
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

/** Les images des icônes d'effet dessinées sur le jeton du personnage. */
const tokenIcons = (page: Page) =>
  page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    return token.effects.children
      .filter((child: any) => child !== token.effects.bg)
      .map((child: any) => String(child.texture?.baseTexture?.resource?.src ?? ''))
      .map((src: string) => src.slice(src.indexOf('icons/')));
  }, WORLD.character);

const mode = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).getFlag('cosmere-rpg', 'mode.stance') as string,
    WORLD.character,
  );

const enabledEffects = (page: Page) =>
  page.evaluate(
    (name) =>
      [...game.actors.getName(name).allApplicableEffects()]
        .filter((effect: any) => !effect.disabled)
        .map((effect: any) => effect.name as string),
    WORLD.character,
  );

/** Utilise un talent ou une action depuis la fiche, ouverte par un double clic sur le jeton. */
async function takeStance(page: Page, itemName: string): Promise<void> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();
  await sheet.locator('nav [data-tab="actions"]').click();
  const before = await page.evaluate(() => game.messages.size as number);
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: itemName }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

/** Le MJ ouvre un combat avec le personnage, puis le termine par le bouton du suivi des combats. */
async function fight(gm: Page): Promise<void> {
  await gm.evaluate(async (name) => {
    const scene = game.scenes.active;
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const token = scene.tokens.getName(name);
    await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
    ]);
    await combat.activate();
    await combat.startCombat();
  }, WORLD.character);
}

async function endCombat(gm: Page): Promise<void> {
  await openSidebarTab(gm, 'combat');
  await gm.locator('#combat [data-action="endCombat"]').click();
  await gm.locator('dialog [data-action="yes"]').click();
  await expect.poll(() => gm.evaluate(() => game.combats.size as number)).toBe(0);
}

/** Compte les appels à `setMode` faits par ce client. */
const spySetMode = (page: Page) =>
  page.evaluate(() => {
    const prototype = (window as any).CONFIG.Actor.documentClass.prototype;
    const original = prototype.setMode;
    (window as any).cacSetModes = [];
    prototype.setMode = function (this: unknown, ...args: string[]) {
      (window as any).cacSetModes.push(args);
      return original.apply(this, args);
    };
  });

const setModes = (page: Page) => page.evaluate(() => (window as any).cacSetModes as string[][]);

test('icône sur le jeton : posée, remplacée, enlevée ; rien si le réglage est coupé', async ({
  gm,
  player,
}) => {
  try {
    await prepare(gm.page);
    expect(await tokenIcons(player.page)).toEqual([]);

    await takeStance(player.page, 'Flamestance');
    await expect.poll(() => tokenIcons(player.page)).toEqual([ICONS.Flamestance]);

    await takeStance(player.page, 'Vigilant Stance');
    await expect.poll(() => tokenIcons(player.page)).toEqual([ICONS['Vigilant Stance']]);

    await gm.page.evaluate((id) => game.settings.set(id, 'stances', false), MODULE_ID);
    await expect.poll(() => tokenIcons(player.page)).toEqual([]);
    await gm.page.evaluate((id) => game.settings.set(id, 'stances', true), MODULE_ID);
    await expect.poll(() => tokenIcons(player.page)).toEqual([ICONS['Vigilant Stance']]);

    await takeStance(player.page, 'End Stance');
    await expect.poll(() => tokenIcons(player.page)).toEqual([]);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page);
  }
});

/** Donne aux actions des talents la forme du Handbook : sans modalité, et « flame-stance » au lieu de « flamestance ». */
const likeHandbook = (gm: Page) =>
  gm.evaluate(async (name) => {
    for (const talent of game.actors.getName(name).items) {
      if (talent.type !== 'talent') continue;
      for (const action of talent.items) {
        const id = talent.system.id.replace(/([^-])stance$/, '$1-stance');
        await action.update({ system: { id, modality: '' } });
      }
    }
  }, WORLD.character);

test('talents à la forme du Handbook : l’action sans modalité fait prendre la posture', async ({
  gm,
  player,
}) => {
  try {
    await prepare(gm.page);
    await likeHandbook(gm.page);

    await takeStance(player.page, 'Flamestance');
    await expect.poll(() => mode(gm.page)).toBe('flamestance');
    await expect.poll(() => enabledEffects(gm.page)).toEqual(['Flamestance']);
    await expect.poll(() => tokenIcons(player.page)).toEqual([ICONS.Flamestance]);

    await takeStance(player.page, 'Vigilant Stance');
    await expect.poll(() => mode(gm.page)).toBe('vigilant-stance');
    await expect.poll(() => enabledEffects(gm.page)).toEqual(['Vigilant Stance']);

    await takeStance(player.page, 'End Stance');
    await expect.poll(() => enabledEffects(gm.page)).toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page);
  }
});

test('fin du combat : la posture s’arrête une seule fois avec deux MJ', async ({
  browser,
  baseURL,
  gm,
  player,
}) => {
  await gm.page.evaluate(
    (name) => User.create({ name, role: CONST.USER_ROLES.GAMEMASTER }),
    SECOND_GM,
  );
  const second = await join(browser, baseURL!, SECOND_GM);
  try {
    await prepare(gm.page);

    await takeStance(player.page, 'Flamestance');
    await expect.poll(() => tokenIcons(player.page)).toEqual([ICONS.Flamestance]);
    for (const page of [gm.page, second.page, player.page]) await spySetMode(page);
    await fight(gm.page);
    await endCombat(gm.page);

    await expect.poll(() => mode(gm.page)).toBe('end-stance');
    await expect.poll(() => enabledEffects(gm.page)).toEqual([]);
    await expect.poll(() => tokenIcons(player.page)).toEqual([]);
    const calls = [];
    for (const page of [gm.page, second.page, player.page]) calls.push(...(await setModes(page)));
    expect(calls).toEqual([['stance', 'end-stance']]);

    // Réglage coupé : la posture reste après le combat.
    await gm.page.evaluate((id) => game.settings.set(id, 'stancesEndWithCombat', false), MODULE_ID);
    await takeStance(player.page, 'Flamestance');
    await expect.poll(() => mode(gm.page)).toBe('flamestance');
    await fight(gm.page);
    await endCombat(gm.page);
    await gm.page.waitForTimeout(1000);
    expect(await mode(gm.page)).toBe('flamestance');

    for (const session of [gm, second, player]) {
      expect(moduleErrors(session), 'erreurs du module').toEqual([]);
    }
  } finally {
    await leave(second);
    await restore(gm.page);
    await gm.page.evaluate((name) => game.users.getName(name).delete(), SECOND_GM);
  }
});

// Santé à 0 (#53), par les gestes : la santé saisie sur la fiche, les boutons de la carte. Le MJ puis le joueur.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, openSidebarTab, tokenPoint } from './gestures';
import { MODULE_ID, WORLD } from './world';

const HEALTH = 5;

const sheetOf = (page: Page) => page.locator('.application.sheet.actor');

async function openSheetAsGm(gm: Page): Promise<void> {
  await openSidebarTab(gm, 'actors');
  await gm.locator('#actors .directory-item.actor', { hasText: WORLD.character }).click();
}

async function openSheetAsPlayer(player: Page): Promise<void> {
  const { x, y } = await tokenPoint(player, WORLD.character);
  // Foundry ne voit le jeton survolé qu'après un mouvement de la souris.
  await player.mouse.move(x, y, { steps: 5 });
  await player.mouse.dblclick(x, y);
}

/** Saisit la santé sur la fiche ouverte, puis la ferme. */
async function typeHealth(page: Page, value: number): Promise<void> {
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  await sheet.locator('.resource.hea .bar').click();
  const input = sheet.locator('.resource.hea input');
  await input.fill(String(value));
  await input.press('Tab');
  await expect.poll(() => character(page).then((c) => c.health)).toBe(value);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

const character = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return {
      health: actor.system.resources.hea.value as number,
      statuses: [...actor.statuses].sort() as string[],
    };
  }, WORLD.character);

/** Les cartes de la fonction, et les jets de blessure du système. */
const cards = (page: Page) =>
  page.evaluate((id) => {
    const messages = game.messages.contents as any[];
    return {
      falls: messages.filter((m) => m.flags[id]?.zeroHealth).map((m) => m.id as string),
      injuries: messages.filter((m) => m.flags['cosmere-rpg']?.message?.type === 'injury').length,
    };
  }, MODULE_ID);

const cardButton = (page: Page, id: string, name: 'unconscious' | 'injury') =>
  page.locator(`#chat [data-message-id="${id}"] button.cac-${name}`);

async function prepare(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ name, health }) => {
      await game.actors.getName(name).update({ 'system.resources.hea.value': health });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { name: WORLD.character, health: HEALTH },
  );
}

async function restore(gm: Page, player: Page): Promise<void> {
  for (const page of [gm, player]) {
    await page.evaluate(() => {
      for (const app of foundry.applications.instances.values()) {
        if (app.element?.matches('.sheet')) void app.close();
      }
    });
  }
  await gm.evaluate(
    async ({ name, id }) => {
      const actor = game.actors.getName(name);
      for (const status of ['unconscious', 'prone']) {
        await actor.toggleStatusEffect(status, { active: false });
      }
      await actor.update({ [`flags.-=${id}`]: null, 'system.resources.hea.value': 0 });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { name: WORLD.character, id: MODULE_ID },
  );
}

/** La chute, puis les deux boutons, depuis la page de `actor`. */
async function playFall(actor: Page, open: (page: Page) => Promise<void>): Promise<string> {
  await open(actor);
  await typeHealth(actor, 0);
  await expect.poll(() => cards(actor).then((c) => c.falls.length)).toBe(1);
  const [id] = (await cards(actor)).falls;

  await openChat(actor);
  await cardButton(actor, id!, 'unconscious').click();
  await expect.poll(() => character(actor).then((c) => c.statuses)).toContain('prone');
  expect((await character(actor)).statuses).toContain('unconscious');
  await expect(cardButton(actor, id!, 'unconscious')).toBeDisabled();

  await cardButton(actor, id!, 'injury').click();
  await expect.poll(() => cards(actor).then((c) => c.injuries)).toBe(1);
  await expect(cardButton(actor, id!, 'injury')).toBeDisabled();
  return id!;
}

test('le MJ : chute à 0 depuis la fiche, Unconscious, blessure, puis dégât à 0', async ({
  gm,
  player,
}) => {
  try {
    await prepare(gm.page);
    const id = await playFall(gm.page, openSheetAsGm);

    // Le propriétaire voit la carte, dans son état.
    await openChat(player.page);
    await expect(cardButton(player.page, id, 'injury')).toBeDisabled();

    // Un dégât reçu à 0 : la carte revient avec le seul jet de blessure ; le joueur, qui n'est pas son auteur, le lance.
    await gm.page.evaluate(async (name) => {
      await game.actors.getName(name).applyDamage([{ amount: 20, type: 'keen' }]);
    }, WORLD.character);
    await expect.poll(() => cards(gm.page).then((c) => c.falls.length)).toBe(2);
    const hit = (await cards(gm.page)).falls[1]!;
    await expect(cardButton(player.page, hit, 'unconscious')).toHaveCount(0);
    await cardButton(player.page, hit, 'injury').click();
    await expect.poll(() => cards(gm.page).then((c) => c.injuries)).toBe(2);
    await openChat(gm.page);
    await expect(cardButton(gm.page, hit, 'injury')).toBeDisabled();

    // Au-dessus de 0, les cartes restent.
    await openSheetAsGm(gm.page);
    await typeHealth(gm.page, 3);
    await openChat(gm.page);
    await expect(cardButton(gm.page, id, 'unconscious')).toBeDisabled();
    expect((await cards(gm.page)).falls).toHaveLength(2);
    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

test('le joueur : chute à 0 depuis la fiche, Unconscious, blessure', async ({ gm, player }) => {
  try {
    await prepare(gm.page);
    await playFall(player.page, openSheetAsPlayer);
    expect((await cards(gm.page)).falls).toHaveLength(1);
    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page, player.page);
  }
});

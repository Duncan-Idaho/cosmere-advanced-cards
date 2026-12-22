// « Se relever » (#122) par les gestes du joueur : l'action suit Prone, s'utilise de la fiche et de la barre de
// raccourcis, et fait ce que fait le bouton du suivi d'Advanced Encounters (fork), ou retire Prone avec un rappel.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openSheet, openSidebarTab } from './gestures';
import { ENCOUNTERS } from './modules';
import { WORLD } from './world';

const ACTION = 'Stand Up';
const ITEM_ID = 'cacStandUpAction';

const setStatus = (gm: Page, status: string, active: boolean) =>
  gm.evaluate(
    ({ name, status, active }) =>
      game.actors.getName(name).toggleStatusEffect(status, { active }) as Promise<unknown>,
    { name: WORLD.character, status, active },
  );

/** Ce que la page voit du personnage. */
const state = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return {
      prone: actor.statuses.has('prone') as boolean,
      actions: actor.items
        .filter((item: any) => item.system.id === 'cac-stand-up')
        .map((item: any) => item.id as string),
    };
  }, WORLD.character);

const fallen = (page: Page) =>
  expect.poll(() => state(page)).toEqual({ prone: true, actions: [ITEM_ID] });
const standing = (page: Page) =>
  expect.poll(() => state(page)).toEqual({ prone: false, actions: [] });

const messages = (page: Page) =>
  page.evaluate(() =>
    game.messages.contents.map((message: any) => ({
      content: message.content as string,
      rolls: message.rolls.length as number,
      whisper: message.whisper.length as number,
    })),
  );

/** Clique « utiliser » sur l'action, dans l'onglet ouvert de la fiche. */
async function useAction(page: Page): Promise<void> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: ACTION }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

test('l’action suit Prone, retire l’état avec un rappel et reste valable en macro', async ({
  gm,
  player,
}) => {
  const page = player.page;
  await standing(page);

  await setStatus(gm.page, 'prone', true);
  await fallen(page);
  expect(
    await page.evaluate(async () => (await fetch('icons/svg/up.svg', { method: 'HEAD' })).ok),
  ).toBe(true);

  // La fiche ouverte se redessine : l'action y est, glissée dans la barre de raccourcis.
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  const entry = sheet.locator('app-actor-actions-list-entry li.item.usable', {
    has: page.locator('.name', { hasText: ACTION }),
  });
  await expect(entry).toBeVisible();
  const slot = page.locator('#hotbar [data-slot="1"]');
  // La fiche couvre la barre : remontée et raccourcie.
  await page.evaluate(() => {
    for (const app of foundry.applications.instances.values() as Iterable<any>) {
      if (app.element.matches('.sheet.actor')) app.setPosition({ top: 0, height: 500 });
    }
  });
  await entry.dragTo(slot);
  await expect.poll(() => page.evaluate(() => !!game.user.hotbar[1])).toBe(true);

  // Un monde neuf a ses messages d'accueil.
  const start = (await messages(gm.page)).length;
  await entry.locator('[data-action="use-item"]').click();
  await standing(page);
  await expect(entry).toHaveCount(0);
  await sheet.locator('[data-action="close"]').click();
  await settled(page, gm.page);
  const added = (await messages(gm.page)).slice(start);
  expect(added).toEqual([{ content: expect.stringContaining('5 feet'), rolls: 0, whisper: 2 }]);

  // Seconde chute : la même macro, par la barre.
  await setStatus(gm.page, 'prone', true);
  await fallen(page);
  await slot.click();
  await standing(page);
  await expect.poll(() => messages(gm.page).then((all) => all.length)).toBe(start + 2);

  await page.evaluate(() => game.user.assignHotbarMacro(null, 1));
  await gm.page.evaluate(() => Promise.all(game.macros.map((macro: any) => macro.delete())));
});

test('réglage coupé : l’action disparaît, et revient quand on le rétablit', async ({
  gm,
  player,
}) => {
  const set = (value: boolean) =>
    gm.page.evaluate(
      (value) => game.settings.set('cosmere-advanced-cards', 'standUp', value),
      value,
    );
  await setStatus(gm.page, 'prone', true);
  await fallen(player.page);
  await set(false);
  await expect.poll(() => state(player.page)).toEqual({ prone: true, actions: [] });
  await set(true);
  await fallen(player.page);
  await setStatus(gm.page, 'prone', false);
  await standing(player.page);
});

/** Combat démarré avec le seul personnage, à son tour. */
const startCombat = (gm: Page) =>
  gm.evaluate(async (name) => {
    const scene = game.scenes.active;
    const token = scene.tokens.getName(name);
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const [combatant] = await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
    ]);
    await combat.activate();
    await combat.startCombat();
    await combatant.onTurnStart?.();
  }, WORLD.character);

/** Ce que le fork note sur le combattant : la réduction de vitesse et les actions gratuites. */
const noted = (page: Page) =>
  page.evaluate((id) => {
    const combatant = game.combats.contents[0].combatants.contents[0];
    return {
      penalty: (combatant.getFlag(id, 'standUpSpeedPenalty') ?? 0) as number,
      free: ((combatant.getFlag(id, 'freeActionsUsed') ?? []) as { name: string }[]).length,
    };
  }, ENCOUNTERS);

test(
  'avec Advanced Encounters : même effet que le bouton du suivi, et refus sous Restrained',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    const page = player.page;
    const api = await gm.page.evaluate(
      (id) => typeof (game.modules.get(id) as any)?.api?.standUp === 'function',
      ENCOUNTERS,
    );
    test.info().annotations.push({ type: 'API du fork', description: String(api) });
    await startCombat(gm.page);
    await setStatus(gm.page, 'prone', true);
    await fallen(page);

    // L'amont n'a pas l'API : retrait et rappel.
    if (!api) {
      await useAction(page);
      await standing(page);
      await expect
        .poll(() => messages(gm.page).then((all) => all.at(-1)!.content))
        .toContain('5 feet');
      return;
    }

    await setStatus(gm.page, 'restrained', true);
    await useAction(page);
    await expect(page.locator('#notifications')).toContainText('cannot stand up');
    await settled(page, gm.page);
    expect((await state(page)).prone).toBe(true);
    expect(await noted(gm.page)).toEqual({ penalty: 0, free: 0 });
    await setStatus(gm.page, 'restrained', false);

    const before = (await messages(gm.page)).length;
    await useAction(page);
    await standing(page);
    await expect.poll(() => noted(gm.page)).toEqual({ penalty: 5, free: 1 });
    await settled(page, gm.page);
    // Une seule action gratuite, et ni carte ni rappel du module.
    expect(await noted(gm.page)).toEqual({ penalty: 5, free: 1 });
    expect(await messages(gm.page)).toHaveLength(before);

    // Le bouton du suivi, après une autre chute, fait le même effet et retire aussi l'action.
    await setStatus(gm.page, 'prone', true);
    await fallen(page);
    await openSidebarTab(page, 'combat');
    await page.locator('#combat [data-action="standUp"]').click();
    await standing(page);
    await expect.poll(() => noted(gm.page)).toEqual({ penalty: 5, free: 2 });
  },
);

// Actions réservées et passage gratuit (#41), par les gestes du joueur : bouton du rappel, actions utilisées depuis la
// fiche. Avec le fork d'Advanced Encounters (`E2E_ENCOUNTERS_MODULE`, voir CLAUDE.md), ou sans : l'amont n'a pas l'API.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { join, leave, moduleErrors, waitForReady } from './foundry';
import {
  ENCOUNTERS,
  openChat,
  target,
  tokenPoint,
  toggleEncounters,
  useFromSheet,
} from './gestures';
import { MODULE_ID, WORLD } from './world';

const CLAW = 'Griffe d’essai';
/** Flamestance et Vigilant Stance (`heroic-paths`). */
const TALENTS = ['9iwqXlfJWsySFuax', '8mJC2HnsN3OQ2J20'];

const hasApi = (page: Page) =>
  page.evaluate(
    (id) => typeof (game.modules.get(id) as any)?.api?.addActionGroup === 'function',
    ENCOUNTERS,
  );

const setStance = (page: Page, stance: string) =>
  page.evaluate(({ name, stance }) => game.actors.getName(name).setMode('stance', stance), {
    name: WORLD.character,
    stance,
  });

/** Jetons en cases : le personnage seul, puis un ennemi à son contact ; combat lancé, à son tour. */
const prepare = (gm: Page) =>
  gm.evaluate(
    async ({ world, claw, talents }) => {
      const scene = game.scenes.active;
      const initial = scene.tokens.map((token: any) => ({
        _id: token.id,
        x: token.x,
        y: token.y,
        disposition: token.disposition,
      }));
      const spot = (name: string, x: number, y: number, disposition: number) => ({
        _id: scene.tokens.getName(name).id,
        x: x * 100,
        y: y * 100,
        disposition,
      });
      await scene.updateEmbeddedDocuments(
        'Token',
        [
          spot(world.character, 7, 5, 1),
          spot(world.adversary, 11, 5, -1),
          spot(world.ally, 7, 8, 1),
        ],
        { animate: false },
      );
      const actor = game.actors.getName(world.character);
      const items: any[] = [];
      for (const id of talents) {
        items.push((await game.packs.get('cosmere-rpg.heroic-paths').getDocument(id)).toObject());
      }
      items.push({
        name: claw,
        type: 'action',
        system: {
          id: 'cac-test-claw',
          activation: { type: 'skill_test', cost: { type: 'act', value: 1 } },
          skillTest: { skill: 'ath', attribute: 'str' },
          damage: { formula: '1d6', type: 'keen' },
        },
      });
      await actor.createEmbeddedDocuments('Item', items);
      const combat = await (globalThis as any).Combat.create({ scene: scene.id });
      const token = scene.tokens.getName(world.character);
      const [combatant] = await combat.createEmbeddedDocuments('Combatant', [
        { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
      ]);
      await combat.activate();
      await combat.startCombat();
      await combatant.onTurnStart?.();
      return initial as object[];
    },
    { world: WORLD, claw: CLAW, talents: TALENTS },
  );

/** L'ennemi arrive au contact : le MJ actif envoie le rappel. */
const approach = (gm: Page) =>
  gm.evaluate(async (name) => {
    const scene = game.scenes.active;
    await scene.updateEmbeddedDocuments(
      'Token',
      [{ _id: scene.tokens.getName(name).id, x: 800, y: 500 }],
      { animate: false },
    );
  }, WORLD.adversary);

const restore = (gm: Page, initial: object[]) =>
  gm.evaluate(
    async ({ initial, name }) => {
      for (const combat of [...game.combats]) await combat.delete();
      await game.scenes.active.updateEmbeddedDocuments('Token', initial, { animate: false });
      const actor = game.actors.getName(name);
      await actor.unsetFlag('cosmere-rpg', 'mode.stance');
      await actor.deleteEmbeddedDocuments(
        'Item',
        actor.items.map((item: any) => item.id),
      );
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { initial, name: WORLD.character },
  );

/** Actions restantes : groupe ordinaire, et groupe réservé (`null` s'il n'y en a pas). */
const actions = (page: Page) =>
  page.evaluate((id) => {
    const groups = (game.combats.contents[0].combatants.contents[0].getFlag(
      id,
      'actionsAvailableGroups',
    ) ?? []) as { remaining: number; filter?: string }[];
    return {
      base: groups.find((group) => !group.filter)?.remaining ?? null,
      reserved: groups.find((group) => group.filter)?.remaining ?? null,
      filter: groups.find((group) => group.filter)?.filter ?? null,
    };
  }, ENCOUNTERS);

const reminder = (page: Page) =>
  page.locator('#chat .chat-message', { hasText: 'Flamestance' }).first();

const clearTargets = (page: Page) =>
  page.evaluate(() => {
    for (const token of [...game.user.targets]) {
      (token as any).setTarget(false, { releaseOthers: false });
    }
  });

test('avec Advanced Encounters : action réservée de Flame et passage gratuit de Vigilant', async ({
  browser,
  baseURL,
  gm,
}) => {
  test.setTimeout(360_000);
  let player: Awaited<ReturnType<typeof join>> | undefined;
  let initial: object[] = [];
  try {
    await toggleEncounters(gm.page, true);
    const api = await hasApi(gm.page);
    test.info().annotations.push({ type: 'API du fork', description: String(api) });
    initial = await prepare(gm.page);
    player = await join(browser, baseURL!, WORLD.player, { canvas: true });
    const page = player.page;
    await openChat(page);
    await setStance(page, 'flamestance');
    await approach(gm.page);
    await expect(reminder(page)).toBeVisible();
    const button = reminder(page).locator('button.cac-flurry');

    // Sans l'API (amont) : le rappel seul, et rien de plus.
    if (!api) {
      await expect(button).toHaveCount(0);
      expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
      expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
      return;
    }

    await expect(reminder(page)).toContainText(WORLD.adversary);
    await button.click();
    await expect.poll(() => actions(gm.page).then(({ reserved }) => reserved)).toBe(1);
    await expect(button).toBeDisabled();

    // Le groupe et son filtre survivent à un rechargement.
    await page.reload();
    await waitForReady(page);
    await openChat(page);
    await expect(button).toBeDisabled();
    expect(await actions(page)).toEqual({
      base: 3,
      reserved: 1,
      filter: `${MODULE_ID}.flamestance`,
    });

    // Une attaque contre un autre que l'ennemi isolé prend dans les actions ordinaires.
    // Le champ du chat a le clavier après le rechargement : la touche de ciblage s'y écrirait.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await target(page, WORLD.ally);
    await useFromSheet(page, CLAW);
    await expect.poll(() => actions(gm.page)).toMatchObject({ base: 2, reserved: 1 });
    await clearTargets(page);
    await target(page, WORLD.adversary);
    await useFromSheet(page, CLAW);
    await expect.poll(() => actions(gm.page)).toMatchObject({ base: 2, reserved: 0 });
    await clearTargets(page);

    // Au tour suivant, le groupe réservé a disparu.
    await gm.page.evaluate(async () => {
      const combat = game.combats.contents[0];
      await combat.nextRound();
      // Le tour s'active à part, comme par « Activate Turn » : le fork remet alors les actions.
      await combat.update({ turn: 0 });
    });
    await expect.poll(() => actions(gm.page)).toMatchObject({ base: 3, reserved: null });

    // De Vigilant à Flamestance, depuis la fiche : aucune action décomptée.
    await setStance(page, 'vigilant-stance');
    await useFromSheetStance(page, 'Flamestance');
    await expect
      .poll(() =>
        page.evaluate(
          (name) => game.actors.getName(name).getFlag('cosmere-rpg', 'mode.stance') as string,
          WORLD.character,
        ),
      )
      .toBe('flamestance');
    await page.waitForTimeout(1000);
    expect(await actions(gm.page)).toMatchObject({ base: 3 });
    // Hors de Vigilant, la même action coûte.
    await setStance(page, 'ironstance');
    await useFromSheetStance(page, 'Flamestance');
    await expect.poll(() => actions(gm.page)).toMatchObject({ base: 2 });

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    if (player) await leave(player);
    await restore(gm.page, initial);
    await toggleEncounters(gm.page, false);
  }
});

test('avec Advanced Encounters : attaquer l’allié d’un gardien en Stonestance coûte une action de plus', async ({
  browser,
  baseURL,
  gm,
}) => {
  test.setTimeout(240_000);
  let player: Awaited<ReturnType<typeof join>> | undefined;
  let initial: object[] = [];
  const guardStance = (stance: string) =>
    gm.page.evaluate(({ name, stance }) => game.actors.getName(name).setMode('stance', stance), {
      name: WORLD.adversary,
      stance,
    });
  try {
    await toggleEncounters(gm.page, true);
    test.skip(!(await hasApi(gm.page)), 'l’amont n’a pas l’API');
    initial = await prepare(gm.page);
    // Le personnage passe dans le camp adverse : il attaque l’allié, sous les yeux d’un gardien à son contact.
    await gm.page.evaluate(async (names) => {
      const scene = game.scenes.active;
      const spot = (name: string, x: number, disposition: number) => ({
        _id: scene.tokens.getName(name).id,
        x: x * 100,
        y: 500,
        disposition,
      });
      await scene.updateEmbeddedDocuments(
        'Token',
        [spot(names.character, 7, -1), spot(names.adversary, 8, 1), spot(names.ally, 6, 1)],
        { animate: false },
      );
    }, WORLD);
    await guardStance('stonestance');
    player = await join(browser, baseURL!, WORLD.player, { canvas: true });
    const page = player.page;
    await openChat(page);
    // Le champ du chat ne doit pas garder le clavier : la touche de ciblage s'y écrirait.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await target(page, WORLD.ally);
    await useFromSheet(page, CLAW, { extraMessages: 1 });
    await expect.poll(() => actions(gm.page)).toMatchObject({ base: 1 });
    await expect(page.locator('#chat .chat-message', { hasText: 'Stonestance' })).toBeVisible();

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    if (player) await leave(player);
    await guardStance('end-stance');
    await restore(gm.page, initial);
    await toggleEncounters(gm.page, false);
  }
});

/** Prend une posture depuis la fiche : l'action n'a ni fenêtre de jet ni de consommation. */
async function useFromSheetStance(page: Page, name: string): Promise<void> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: name }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

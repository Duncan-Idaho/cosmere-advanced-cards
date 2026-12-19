// Postures de position (#40), par les gestes du joueur : le personnage se déplace au clavier, ou attaque depuis une
// fiche, et le message arrive chez le MJ et le joueur. Wind et Stone n'ont pas de talent dans le pack du système : leur
// posture est posée par `setMode`, comme le ferait l'action du Handbook.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { openChat, target, targetNames, tokenPoint, useFromSheet } from './gestures';
import { MODULE_ID, WORLD } from './world';

/** Une case de la scène d'essai, en pixels. */
const SQUARE = 100;
const EXTRA = 'Second adversaire d’essai';
const CLAW = 'Griffe d’essai';

interface Spot {
  x: number;
  y: number;
  disposition: number;
}

/** Place les jetons (en cases) et fixe leur camp : 1 amical, -1 hostile. */
async function place(gm: Page, spots: Record<string, Spot>): Promise<void> {
  await gm.evaluate(
    async ({ spots, square }) => {
      const scene = game.scenes.active;
      const updates = Object.entries(spots as Record<string, Spot>).map(([name, spot]) => ({
        _id: scene.tokens.getName(name).id,
        x: spot.x * square,
        y: spot.y * square,
        disposition: spot.disposition,
      }));
      await scene.updateEmbeddedDocuments('Token', updates, { animate: false });
    },
    { spots, square: SQUARE },
  );
}

const positions = (gm: Page) =>
  gm.evaluate(() =>
    game.scenes.active.tokens.map((token: any) => ({
      _id: token.id as string,
      x: token.x as number,
      y: token.y as number,
      disposition: token.disposition as number,
    })),
  );

const setStance = (page: Page, stance: string) =>
  page.evaluate(({ name, stance }) => game.actors.getName(name).setMode('stance', stance), {
    name: WORLD.character,
    stance,
  });

/** Le MJ ouvre un combat avec le personnage. */
const fight = (gm: Page) =>
  gm.evaluate(async (name) => {
    const scene = game.scenes.active;
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const token = scene.tokens.getName(name);
    await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
    ]);
    await combat.activate();
    await combat.startCombat();
  }, WORLD.character);

/** Les messages de position du module, vus par ce client. */
const messages = (page: Page) =>
  page.evaluate(
    (id) =>
      game.messages.contents
        .filter((message: any) => message.flags[id])
        .map((message: any) => message.content as string),
    MODULE_ID,
  );

/** Un monde neuf est en pause : le joueur ne pourrait pas déplacer son jeton. */
const setPause = (gm: Page, paused: boolean) =>
  gm.evaluate((paused) => game.togglePause(paused, { broadcast: true }), paused);

/** Le joueur sélectionne son jeton et le pousse d'une case avec une flèche. */
async function step(player: Page, key: 'ArrowLeft' | 'ArrowRight'): Promise<void> {
  const before = await player.evaluate(
    (name) => canvas.scene.tokens.getName(name).x as number,
    WORLD.character,
  );
  const { x, y } = await tokenPoint(player, WORLD.character);
  await player.mouse.move(x, y, { steps: 5 });
  await player.mouse.click(x, y);
  await player.keyboard.press(key);
  const delta = key === 'ArrowRight' ? SQUARE : -SQUARE;
  await expect
    .poll(() =>
      player.evaluate((name) => canvas.scene.tokens.getName(name).x as number, WORLD.character),
    )
    .toBe(before + delta);
  // Le temps du rappel, que le MJ groupe avec les mouvements voisins.
  await player.waitForTimeout(1000);
}

async function restore(
  gm: Page,
  player: Page,
  initial: Awaited<ReturnType<typeof positions>>,
): Promise<void> {
  await player.evaluate(() => {
    canvas.tokens.releaseAll();
    for (const token of [...game.user.targets]) {
      (token as any).setTarget(false, { releaseOthers: false });
    }
    for (const app of foundry.applications.instances.values()) {
      if (app.element?.matches('.roll-configuration, .sheet, dialog')) void app.close();
    }
  });
  await expect.poll(() => targetNames(player)).toEqual([]);
  await gm.evaluate(
    async ({ initial, extra, character, ally }) => {
      for (const combat of [...game.combats]) await combat.delete();
      const scene = game.scenes.active;
      await scene.tokens.getName(extra)?.delete();
      await scene.updateEmbeddedDocuments('Token', initial, { animate: false });
      for (const name of [character, ally]) {
        const actor = game.actors.getName(name);
        await actor.unsetFlag('cosmere-rpg', 'mode.stance');
        await actor.deleteEmbeddedDocuments(
          'Item',
          actor.items.map((item: any) => item.id),
        );
      }
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { initial, extra: EXTRA, character: WORLD.character, ally: WORLD.ally },
  );
}

const noErrors = (...sessions: Parameters<typeof moduleErrors>[0][]) => {
  for (const session of sessions) {
    expect(moduleErrors(session), 'erreurs du module').toEqual([]);
  }
};

test('Flame : rappel à l’arrivée au contact d’un ennemi seul, une fois par round', async ({
  gm,
  player,
}) => {
  const initial = await positions(gm.page);
  const paused = await gm.page.evaluate(() => game.paused as boolean);
  try {
    await setPause(gm.page, false);
    await place(gm.page, {
      [WORLD.character]: { x: 7, y: 5, disposition: 1 },
      [WORLD.adversary]: { x: 9, y: 5, disposition: -1 },
      [WORLD.ally]: { x: 9, y: 9, disposition: 1 },
    });
    await fight(gm.page);
    await setStance(player.page, 'flamestance');
    await player.page.waitForTimeout(1000);
    expect(await messages(gm.page)).toEqual([]);

    await step(player.page, 'ArrowRight');
    await expect.poll(() => messages(gm.page)).toHaveLength(1);
    await expect.poll(() => messages(player.page)).toHaveLength(1);
    expect((await messages(player.page))[0]).toContain('Flamestance');

    // S'éloigner et revenir : pas de second rappel avant le round suivant.
    await step(player.page, 'ArrowLeft');
    await step(player.page, 'ArrowRight');
    expect(await messages(gm.page)).toHaveLength(1);
    await gm.page.evaluate(() => game.combats.contents[0].nextRound());
    await expect.poll(() => messages(gm.page)).toHaveLength(2);

    await openChat(player.page);
    await expect(player.page.locator('#chat', { hasText: 'Flamestance' })).toBeVisible();
    noErrors(gm, player);
  } finally {
    await restore(gm.page, player.page, initial);
    await setPause(gm.page, paused);
  }
});

test('Wind : rappel au contact de deux ennemis, pas d’un seul', async ({ gm, player }) => {
  const initial = await positions(gm.page);
  const paused = await gm.page.evaluate(() => game.paused as boolean);
  try {
    await setPause(gm.page, false);
    await place(gm.page, {
      [WORLD.character]: { x: 7, y: 5, disposition: 1 },
      [WORLD.adversary]: { x: 9, y: 5, disposition: -1 },
      [WORLD.ally]: { x: 2, y: 9, disposition: 1 },
    });
    await fight(gm.page);
    await setStance(player.page, 'windstance');
    await step(player.page, 'ArrowRight');
    expect(await messages(gm.page)).toEqual([]);

    // Un second ennemi arrive de l'autre côté.
    await gm.page.evaluate(
      async ({ name, extra, square }) => {
        const scene = game.scenes.active;
        const data = scene.tokens.getName(name).toObject();
        delete data._id;
        await scene.createEmbeddedDocuments('Token', [
          { ...data, name: extra, x: 7 * square, y: 5 * square },
        ]);
      },
      { name: WORLD.adversary, extra: EXTRA, square: SQUARE },
    );
    await expect.poll(() => messages(player.page)).toHaveLength(1);
    expect((await messages(player.page))[0]).toContain('Windstance');
    noErrors(gm, player);
  } finally {
    await restore(gm.page, player.page, initial);
    await setPause(gm.page, paused);
  }
});

test('Stone : attaquer un allié du personnage en posture avertit le MJ et l’attaquant', async ({
  gm,
  player,
}) => {
  const initial = await positions(gm.page);
  const paused = await gm.page.evaluate(() => game.paused as boolean);
  try {
    await setPause(gm.page, false);
    // Le joueur attaque avec son second personnage, passé dans le camp ennemi, contre un jeton du camp du premier.
    await place(gm.page, {
      [WORLD.character]: { x: 7, y: 5, disposition: 1 },
      [WORLD.ally]: { x: 8, y: 5, disposition: -1 },
      [WORLD.adversary]: { x: 9, y: 5, disposition: 1 },
    });
    await gm.page.evaluate(
      ({ name, claw }) =>
        game.actors.getName(name).createEmbeddedDocuments('Item', [
          {
            name: claw,
            type: 'action',
            system: {
              id: 'cac-test-claw',
              activation: { type: 'skill_test', cost: { type: 'act', value: 1 } },
              skillTest: { skill: 'ath', attribute: 'str' },
              damage: { formula: '1d6', type: 'keen' },
            },
          },
        ]),
      { name: WORLD.ally, claw: CLAW },
    );
    await setStance(player.page, 'stonestance');
    await target(player.page, WORLD.adversary);

    await useFromSheet(player.page, CLAW, { actorName: WORLD.ally, extraMessages: 1 });

    await expect.poll(() => messages(player.page)).toHaveLength(1);
    const [content] = await messages(gm.page);
    for (const name of [WORLD.character, WORLD.ally, WORLD.adversary]) {
      expect(content).toContain(name);
    }
    noErrors(gm, player);
  } finally {
    await restore(gm.page, player.page, initial);
    await setPause(gm.page, paused);
  }
});

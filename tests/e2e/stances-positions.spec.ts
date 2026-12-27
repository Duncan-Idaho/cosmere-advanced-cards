// Postures de position (#40), par les gestes du joueur : le personnage se déplace au clavier, ou attaque depuis une
// fiche, et le message arrive chez le MJ et le joueur. La posture est posée par `setMode`, comme le ferait l'action du
// talent : Wind et Stone n'en ont pas dans le pack du système.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openChat, target, tokenPoint, useFromSheet } from './gestures';
import { giveStance } from './stance-talents';
import { MODULE_ID, WORLD } from './world';

/** Une case de la scène d'essai, en pixels. */
const SQUARE = 100;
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

/** Le talent d'abord, puis le mode, par le joueur. */
async function setStance(page: Page, stance: string): Promise<void> {
  await giveStance(page, WORLD.character, stance);
  await page.evaluate(({ name, stance }) => game.actors.getName(name).setMode('stance', stance), {
    name: WORLD.character,
    stance,
  });
}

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

/**
 * Le joueur sélectionne son jeton et le pousse d'une case avec une touche : en navigateur piloté, le glissement à la
 * souris n'est pas fiable.
 */
async function step(gm: Page, player: Page, direction: 1 | -1): Promise<void> {
  const before = await player.evaluate(
    (name) => canvas.scene.tokens.getName(name).x as number,
    WORLD.character,
  );
  const { x, y } = await tokenPoint(player, WORLD.character);
  await player.mouse.move(x, y, { steps: 5 });
  await player.mouse.click(x, y);
  // Foundry lit les touches enfoncées 50 ms après l'appui : la touche doit rester tenue.
  // En V14, les flèches ne déplacent plus que la vue : le jeton suit les touches de déplacement (WASD par défaut).
  const v14 = await player.evaluate(() => game.release.generation >= 14);
  const [right, left] = v14 ? ['KeyD', 'KeyA'] : ['ArrowRight', 'ArrowLeft'];
  const key = direction === 1 ? right! : left!;
  await player.keyboard.down(key);
  await expect
    .poll(() =>
      player.evaluate((name) => canvas.scene.tokens.getName(name).x as number, WORLD.character),
    )
    .toBe(before + direction * SQUARE);
  await player.keyboard.up(key);
  // La fin de l'animation, puis du rappel que le MJ groupe avec les mouvements voisins.
  await player.waitForFunction(
    (name) =>
      canvas.tokens.placeables.find((token: any) => token.name === name).animationContexts.size ===
      0,
    WORLD.character,
  );
  await settled(player, gm);
}

test('Flame : rappel à l’arrivée au contact d’un ennemi seul, une fois par round', async ({
  gm,
  player,
}) => {
  await setPause(gm.page, false);
  await place(gm.page, {
    [WORLD.character]: { x: 7, y: 5, disposition: 1 },
    [WORLD.adversary]: { x: 9, y: 5, disposition: -1 },
    [WORLD.ally]: { x: 9, y: 9, disposition: 1 },
  });
  await fight(gm.page);
  await setStance(player.page, 'flamestance');
  await settled(player.page, gm.page);
  expect(await messages(gm.page)).toEqual([]);

  await step(gm.page, player.page, 1);
  await expect.poll(() => messages(gm.page)).toHaveLength(1);
  await expect.poll(() => messages(player.page)).toHaveLength(1);
  expect((await messages(player.page))[0]).toContain('Flamestance');

  // S'éloigner et revenir : pas de second rappel avant le round suivant.
  await step(gm.page, player.page, -1);
  await step(gm.page, player.page, 1);
  expect(await messages(gm.page)).toHaveLength(1);
  await gm.page.evaluate(() => game.combats.contents[0].nextRound());
  await expect.poll(() => messages(gm.page)).toHaveLength(2);

  await openChat(player.page);
  await expect(player.page.locator('#chat', { hasText: 'Flamestance' })).toBeVisible();
});

test('Wind : rappel au contact de deux ennemis, pas d’un seul', async ({ gm, player }) => {
  await setPause(gm.page, false);
  await place(gm.page, {
    [WORLD.character]: { x: 7, y: 5, disposition: 1 },
    [WORLD.adversary]: { x: 9, y: 5, disposition: -1 },
    [WORLD.ally]: { x: 2, y: 9, disposition: 1 },
  });
  await fight(gm.page);
  await setStance(player.page, 'windstance');
  await step(gm.page, player.page, 1);
  expect(await messages(gm.page)).toEqual([]);

  // Un second ennemi arrive de l'autre côté.
  await place(gm.page, { [WORLD.ally]: { x: 7, y: 5, disposition: -1 } });
  await expect.poll(() => messages(player.page)).toHaveLength(1);
  expect((await messages(player.page))[0]).toContain('Windstance');
});

test('Stone : attaquer un allié du personnage en posture avertit le MJ et l’attaquant', async ({
  gm,
  player,
}) => {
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
});

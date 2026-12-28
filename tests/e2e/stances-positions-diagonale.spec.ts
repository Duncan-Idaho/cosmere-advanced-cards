// Flamestance après un déplacement animé, comme au glissement d'un jeton (#114) : la position lue doit être l'arrivée.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { giveStance } from './stance-talents';
import { MODULE_ID, WORLD } from './world';

const reminders = (page: Page) =>
  page.evaluate(
    (id) => game.messages.contents.filter((message: any) => message.flags[id]).length,
    MODULE_ID,
  );

/** Jetons en cases, sans animation ; combat lancé, personnage en Flamestance, ennemi au loin. */
const prepare = (gm: Page) =>
  gm.evaluate(async (names) => {
    const scene = game.scenes.active;
    const spot = (name: string, x: number, y: number, disposition: number) => ({
      _id: scene.tokens.getName(name).id,
      x: x * 100,
      y: y * 100,
      disposition,
    });
    await scene.updateEmbeddedDocuments(
      'Token',
      [spot(names.character, 7, 5, 1), spot(names.adversary, 14, 9, -1), spot(names.ally, 2, 9, 1)],
      { animate: false },
    );
    await game.actors.getName(names.character).setMode('stance', 'flamestance');
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const token = scene.tokens.getName(names.character);
    await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
    ]);
    await combat.activate();
    await combat.startCombat();
  }, WORLD);

for (const [where, x, y] of [
  ['de face', 8, 5],
  ['en diagonale', 8, 6],
] as const) {
  test(`Flame : un ennemi qui arrive de loin ${where} donne le rappel`, async ({ gm, player }) => {
    await giveStance(gm.page, WORLD.character, 'flamestance');
    await prepare(gm.page);
    await settled(gm.page, player.page);
    expect(await reminders(gm.page)).toBe(0);
    await gm.page.evaluate(
      async ({ name, x, y }) => {
        const scene = game.scenes.active;
        await scene.updateEmbeddedDocuments('Token', [
          { _id: scene.tokens.getName(name).id, x: x * 100, y: y * 100 },
        ]);
      },
      { name: WORLD.adversary, x, y },
    );
    await expect.poll(() => reminders(gm.page)).toBe(1);
  });
}

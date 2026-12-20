// Peuple le monde neuf par l'API de Foundry, depuis une session MJ.
import type { Page } from '@playwright/test';
import { waitForReady } from './foundry';
import { MODULE_ID, WORLD } from './world';

export async function enableModule(page: Page): Promise<void> {
  // libWrapper, que l'instance de l'atelier installe, n'est activé que sur demande.
  const libWrapper = !!process.env.E2E_LIBWRAPPER;
  await page.evaluate(
    async ({ id, libWrapper }) => {
      if (!game.modules.get(id)) throw new Error(`module absent de l'instance : ${id}`);
      const configuration = { ...game.settings.get('core', 'moduleConfiguration'), [id]: true };
      if (libWrapper) {
        if (!game.modules.get('lib-wrapper')) throw new Error('lib-wrapper absent de l’instance');
        configuration['lib-wrapper'] = true;
      }
      await game.settings.set('core', 'moduleConfiguration', configuration);
    },
    { id: MODULE_ID, libWrapper },
  );
  await page.reload();
  await waitForReady(page);
}

export async function seedWorld(page: Page): Promise<void> {
  await page.evaluate(async (names) => {
    const player = await User.create({ name: names.player, role: CONST.USER_ROLES.PLAYER });
    const character = await Actor.create({
      name: names.character,
      type: 'character',
      ownership: { default: 0, [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
      system: { attributes: { str: { value: 2 }, spd: { value: 2 }, wil: { value: 2 } } },
    });
    await player.update({ character: character.id });
    const adversary = await Actor.create({ name: names.adversary, type: 'adversary' });

    const ally = await Actor.create({
      name: names.ally,
      type: 'character',
      ownership: { default: 0, [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
      system: { attributes: { str: { value: 3 }, wil: { value: 2 } } },
    });

    const scene = await Scene.create({
      name: names.scene,
      width: 2000,
      height: 1200,
      padding: 0,
      grid: { size: 100, distance: 5, units: 'ft' },
      tokenVision: false,
      initial: { x: 1000, y: 600, scale: 0.8 },
    });
    await scene.activate();
    await scene.createEmbeddedDocuments(
      'Token',
      [character, adversary, ally].map((actor, index) => ({
        name: actor.name,
        actorId: actor.id,
        actorLink: true,
        x: [700, 1200, 900][index],
        y: [500, 500, 800][index],
      })),
    );
  }, WORLD);
}

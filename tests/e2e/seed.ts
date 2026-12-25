// Peuple le monde neuf par l'API de Foundry, depuis une session MJ.
import type { Page } from '@playwright/test';
import { BENCH } from './modules';
import { setAutomation } from './rules';
import { WORLD } from './world';

export async function seedWorld(page: Page): Promise<void> {
  await page.evaluate(async (names) => {
    // Créé par la mise en place du kit.
    const player = game.users.getName(names.player);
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
  // Le socle reprend au premier lancement les réglages d'avant lui : règles des cartes en auto. Les essais partent de tout
  // en manuel, son défaut, et choisissent ce qu'ils jouent en auto.
  await setAutomation(page, 'manual');
  // Le monde auquel chaque essai revient (bench-module/bench.js).
  await page.evaluate((id) => game.modules.get(id).api.remember(), BENCH);
}

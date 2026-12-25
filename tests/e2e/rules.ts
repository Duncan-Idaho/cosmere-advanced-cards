// Les règles du socle, en manuel ou en auto, et une rencontre menée jusqu'à ce qu'il ait réglé l'étape.
import type { Page } from '@playwright/test';
import { settled } from './foundry';
import { SYSTEM } from './world';

type Mode = 'manual' | 'auto';

/** Toutes les règles dans un mode, sauf celles nommées. */
export const setAutomation = (gm: Page, general: Mode, rules: Record<string, Mode> = {}) =>
  gm.evaluate(({ id, value }) => game.settings.set(id, 'automation', value) as Promise<void>, {
    id: SYSTEM,
    value: { default: general, rules },
  });

/** Tout ce que les gestes ont mis en file chez le MJ est réglé, et les pages sont au repos. */
export async function rulesSettled(gm: Page, ...others: Page[]): Promise<void> {
  await settled(...others, gm);
  await gm.evaluate((id) => game.modules.get(id).api.turns.settled() as Promise<void>, SYSTEM);
  await settled(gm, ...others);
}

/** Lance une rencontre avec les jetons nommés, dans cet ordre ; aucun tour n'est encore pris. */
export const startCombat = (gm: Page, names: string[]) =>
  gm.evaluate(async (names) => {
    const scene = game.scenes.active;
    const combat = await Combat.create({ scene: scene.id });
    const tokens = names.map((name) => scene.tokens.getName(name));
    await combat.createEmbeddedDocuments(
      'Combatant',
      tokens.map((token: any) => ({
        tokenId: token.id,
        sceneId: scene.id,
        actorId: token.actorId,
      })),
    );
    await combat.activate();
    await combat.startCombat();
  }, names);

/** Prend le tour d'un combattant : celui d'avant finit. */
export const takeTurn = (gm: Page, name: string) =>
  gm.evaluate(async (name) => {
    const { combat } = game;
    const turn = combat.turns.findIndex((combatant: any) => combatant.name === name);
    await combat.update({ turn });
  }, name);

export const nextRound = (gm: Page) => gm.evaluate(() => game.combat.nextRound() as Promise<void>);

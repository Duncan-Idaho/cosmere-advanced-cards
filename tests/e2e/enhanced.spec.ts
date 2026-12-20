// Enhanced (#98) : un effet qui pose `system.attributes.spd.bonus` compte dans `@attr.spd` des formules de jet,
// sans toucher aux défenses ; réglage « États » coupé : données du système.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { MODULE_ID, WORLD } from './world';

const read = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    const roll = await new (window as any).Roll(
      '@attr.spd + @attr.str',
      actor.getRollData(),
    ).evaluate();
    return {
      spd: actor.getRollData().attr.spd as number,
      formula: roll.total as number,
      speed: actor.system.attributes.spd.value as number,
      bonus: actor.system.attributes.spd.bonus as number,
      defenses: JSON.stringify(
        Object.fromEntries(
          Object.entries(actor.system.defenses).map(([id, d]: [string, any]) => [id, d.value]),
        ),
      ),
    };
  }, name);

test('le bonus Enhanced compte dans @attr, pas dans les défenses ; réglage coupé : système', async ({
  gm,
  player,
}) => {
  const effectIds: string[] = [];
  try {
    const before = await read(gm.page, WORLD.character);
    expect(before.spd).toBe(before.speed);

    const id = await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [
        {
          name: 'Enhanced [+2 Speed]',
          changes: [{ key: 'system.attributes.spd.bonus', mode: 2, value: '2' }],
        },
      ]);
      return effect.id as string;
    }, WORLD.character);
    effectIds.push(id);

    for (const session of [gm, player]) {
      await expect.poll(async () => (await read(session.page, WORLD.character)).bonus).toBe(2);
      const after = await read(session.page, WORLD.character);
      expect(after.spd).toBe(before.spd + 2);
      expect(after.formula).toBe(before.formula + 2);
      expect(after.defenses).toBe(before.defenses);
    }

    await gm.page.evaluate((id) => game.settings.set(id, 'conditions', false), MODULE_ID);
    await expect.poll(async () => (await read(player.page, WORLD.character)).spd).toBe(before.spd);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await gm.page.evaluate(
      async ({ name, ids, module }) => {
        await game.settings.set(module, 'conditions', true);
        await game.actors.getName(name).deleteEmbeddedDocuments('ActiveEffect', ids);
      },
      { name: WORLD.character, ids: effectIds, module: MODULE_ID },
    );
  }
});

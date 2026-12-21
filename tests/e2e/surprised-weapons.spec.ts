// *Surprised* au lancement du combat : les armes tenues en main sont rangées (réglage par défaut), ou rappelées, ou
// rien. Un *Surprised* reçu en cours de combat n'y touche pas. Le combat est lancé par le MJ, comme au jeu.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { toggleEncounters } from './gestures';
import { MODULE_ID, WORLD } from './world';

const SWORD = 'Épée d’essai';

const equipped = (page: Page) =>
  page.evaluate(
    ({ name, sword }) => game.actors.getName(name).items.getName(sword).system.equipped as boolean,
    { name: WORLD.character, sword: SWORD },
  );

const messages = (page: Page) =>
  page.evaluate(
    (id) =>
      game.messages.contents
        .filter((message: any) => message.getFlag(id, 'surprisedWeapons'))
        .map((message: any) => message.content as string),
    MODULE_ID,
  );

async function prepare(gm: Page, mode: string, surprised: boolean): Promise<void> {
  await gm.evaluate(
    async ({ name, sword, id, mode, surprised }) => {
      await game.settings.set(id, 'surprisedWeapons', mode);
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [
        { name: sword, type: 'weapon', system: { equipped: true } },
      ]);
      if (surprised) await actor.toggleStatusEffect('surprised', { active: true });
    },
    { name: WORLD.character, sword: SWORD, id: MODULE_ID, mode, surprised },
  );
}

const startCombat = (gm: Page) =>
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

async function restore(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ name, sword, id }) => {
      await game.settings.set(id, 'surprisedWeapons', 'unequip');
      for (const combat of [...game.combats]) await combat.delete();
      await ChatMessage.deleteDocuments([], { deleteAll: true });
      const actor = game.actors.getName(name);
      await actor.toggleStatusEffect('surprised', { active: false });
      const item = actor.items.getName(sword);
      if (item) await item.delete();
    },
    { name: WORLD.character, sword: SWORD, id: MODULE_ID },
  );
}

test('par défaut : l’arme d’un personnage surpris est rangée, un message le dit', async ({
  gm,
}) => {
  try {
    await prepare(gm.page, 'unequip', true);
    await startCombat(gm.page);
    await expect.poll(() => equipped(gm.page)).toBe(false);
    // Une seule exécution : un seul message.
    await expect.poll(() => messages(gm.page).then((all) => all.length)).toBe(1);
    expect((await messages(gm.page))[0]).toContain(SWORD);
    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
  } finally {
    await restore(gm.page);
  }
});

test('personnage non surpris : rien', async ({ gm }) => {
  try {
    await prepare(gm.page, 'unequip', false);
    await startCombat(gm.page);
    await expect.poll(() => gm.page.evaluate(() => game.combat?.started)).toBe(true);
    expect(await equipped(gm.page)).toBe(true);
    expect(await messages(gm.page)).toEqual([]);
  } finally {
    await restore(gm.page);
  }
});

test('rappel seulement : message, arme gardée', async ({ gm }) => {
  try {
    await prepare(gm.page, 'remind', true);
    await startCombat(gm.page);
    await expect.poll(() => messages(gm.page).then((all) => all.length)).toBe(1);
    expect(await equipped(gm.page)).toBe(true);
  } finally {
    await restore(gm.page);
  }
});

test('Surprised reçu en cours de combat : arme gardée', async ({ gm }) => {
  try {
    await prepare(gm.page, 'unequip', false);
    await startCombat(gm.page);
    await expect.poll(() => gm.page.evaluate(() => game.combat?.started)).toBe(true);
    await gm.page.evaluate(
      (name) => game.actors.getName(name).toggleStatusEffect('surprised', { active: true }),
      WORLD.character,
    );
    await expect
      .poll(() =>
        gm.page.evaluate(
          (name) => game.actors.getName(name).statuses.has('surprised'),
          WORLD.character,
        ),
      )
      .toBe(true);
    expect(await equipped(gm.page)).toBe(true);
    expect(await messages(gm.page)).toEqual([]);
  } finally {
    await restore(gm.page);
  }
});

test('avec Advanced Encounters : rangée une seule fois', async ({ gm }) => {
  try {
    await toggleEncounters(gm.page, true);
    await prepare(gm.page, 'unequip', true);
    await startCombat(gm.page);
    await expect.poll(() => equipped(gm.page)).toBe(false);
    await expect.poll(() => messages(gm.page).then((all) => all.length)).toBe(1);
    await gm.page.waitForTimeout(1000);
    expect(await messages(gm.page)).toHaveLength(1);
  } finally {
    await restore(gm.page);
    await toggleEncounters(gm.page, false);
  }
});

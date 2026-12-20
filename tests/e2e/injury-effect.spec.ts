// Effet de blessure, par le geste du joueur : jet de blessure depuis la fiche, puis la flèche « Apply Injury » de la
// carte. Les dés sont forcés chez le joueur, pour que le tirage soit connu.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors, waitForReady } from './foundry';
import { openChat, openSheet, openSidebarTab } from './gestures';
import { MODULE_ID, WORLD } from './world';

/** Chaque dé à N faces rend `ceil((1 - u) × N)`. */
const forceDice = (page: Page, u: number) =>
  page.evaluate((u) => {
    CONFIG.Dice.randomUniform = () => u;
  }, u);

const state = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return {
      injuries: actor.items
        .filter((item: any) => item.type === 'injury')
        .map((item: any) => [item.system.type, item.system.duration.remaining]),
      exhausted: actor.appliedEffects
        .filter((effect: any) => effect.statuses.has('exhausted'))
        .map((effect: any) => effect.stacks as number),
    };
  }, WORLD.character);

const lastId = (page: Page, count: number) =>
  expect
    .poll(() => page.evaluate(() => game.messages.size as number))
    .toBe(count)
    .then(() => page.evaluate(() => game.messages.contents.at(-1).id as string));

test('la flèche de la carte ajoute la blessure avec son état, que la retirer enlève', async ({
  gm,
  player,
}) => {
  const { page } = player;
  const random = await page.evaluateHandle(() => CONFIG.Dice.randomUniform);
  try {
    const count = await page.evaluate(() => game.messages.size as number);
    const sheet = await openSheet(page);
    // 20 au jet de blessure : une plaie, pas la mort.
    await forceDice(page, 0.01);
    await sheet.locator('[data-action="roll-injury"]:visible').first().click();
    const injury = await lastId(page, count + 1);
    await sheet.locator('[data-action="close"]').click();
    await expect(sheet).toHaveCount(0);

    await openChat(page);
    const arrow = page.locator(`#chat [data-message-id="${injury}"] [data-action="apply"]`);
    // 3 au d8 : Exhausted, deux niveaux.
    await forceDice(page, 0.65);
    await arrow.click();
    const added = await lastId(page, count + 2);
    await expect
      .poll(() => state(page))
      .toEqual({
        injuries: [['flesh_wound', 1]],
        exhausted: [2],
      });
    await openChat(gm.page);
    await expect(gm.page.locator(`#chat [data-message-id="${added}"]`)).toContainText('(-2)');

    // Un second clic n'ajoute rien.
    await arrow.click();
    await page.waitForTimeout(1_000);
    expect((await state(page)).injuries).toHaveLength(1);

    // La fiche change les niveaux sans erreur, puis retirer la blessure retire l'état.
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.deleteEmbeddedDocuments(
        'Item',
        actor.items.filter((item: any) => item.type === 'injury').map((item: any) => item.id),
      );
    }, WORLD.character);
    await expect.poll(() => state(page)).toEqual({ injuries: [], exhausted: [] });

    // Deux blessures au compteur (−10) et 10 au d20 : blessure permanente, que la fiche doit dire comme telle.
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [
        { type: 'injury', name: 'Ancienne 1' },
        { type: 'injury', name: 'Ancienne 2' },
      ]);
    }, WORLD.character);
    await forceDice(gm.page, 0.52);
    await gm.page.evaluate((name) => game.actors.getName(name).rollInjury(), WORLD.character);
    const permanent = await lastId(gm.page, count + 3);
    await gm.page.locator(`#chat [data-message-id="${permanent}"] [data-action="apply"]`).click();
    await expect
      .poll(() => state(gm.page).then((s) => s.injuries))
      .toContainEqual(['permanent_injury', 0]);
    // La blessure porte l'icône de son type, celle de la table du système.
    const icons = await gm.page.evaluate(
      ({ name, id }) => [
        game.actors.getName(name).items.find((item: any) => item.system.type === 'permanent_injury')
          .img as string,
        game.messages.get(id).getFlag('cosmere-rpg', 'injury.details').img as string,
      ],
      { name: WORLD.character, id: permanent },
    );
    expect(icons[0]).toBe(icons[1]);

    // La mort (1 au d20, −15 pour trois blessures) : la blessure porte l'état Dead, que la retirer enlève.
    await forceDice(gm.page, 0.99);
    await gm.page.evaluate((name) => game.actors.getName(name).rollInjury(), WORLD.character);
    const death = await lastId(gm.page, count + 5);
    await gm.page.locator(`#chat [data-message-id="${death}"] [data-action="apply"]`).click();
    const dead = () =>
      gm.page.evaluate(
        (name) => game.actors.getName(name).statuses.has('dead') as boolean,
        WORLD.character,
      );
    await expect.poll(dead).toBe(true);
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.items.find((item: any) => item.system.type === 'death').delete();
    }, WORLD.character);
    await expect.poll(dead).toBe(false);
    await openSidebarTab(gm.page, 'actors');
    await gm.page.locator('#actors .directory-item.actor', { hasText: WORLD.character }).click();
    const gmSheet = gm.page.locator('.application.sheet.actor');
    await gmSheet.locator('nav [data-tab="effects"]').click();
    await expect(gmSheet.locator('.item.injury.permanent')).toContainText('Permanent');
    await gm.page.screenshot({ path: 'test-results/blessure-permanente.png' });
    await gmSheet.locator('[data-action="close"]').click();

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await page.evaluate((original) => {
      CONFIG.Dice.randomUniform = original;
    }, random);
    await gm.page.evaluate(async (name) => {
      await ChatMessage.deleteDocuments([], { deleteAll: true });
      const actor = game.actors.getName(name);
      await actor.deleteEmbeddedDocuments(
        'Item',
        actor.items.filter((item: any) => item.type === 'injury').map((item: any) => item.id),
      );
    }, WORLD.character);
  }
});

const ENCOUNTERS = 'cosmere-advanced-encounters';

/** Active ou coupe Advanced Encounters et ce qu'il demande, puis recharge la page du MJ. */
async function toggleEncounters(gm: Page, active: boolean): Promise<void> {
  await gm.evaluate(
    async ({ ids, active }) => {
      const configuration = { ...game.settings.get('core', 'moduleConfiguration') };
      for (const id of ids) if (game.modules.get(id)) configuration[id] = active;
      await game.settings.set('core', 'moduleConfiguration', configuration);
    },
    { ids: ['socketlib', 'lib-wrapper', ENCOUNTERS], active },
  );
  await gm.reload();
  await waitForReady(gm);
}

const surprised = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).statuses.has('surprised'), WORLD.character);

/** Au réglage « début de combat » : la blessure ajoutée par la flèche, puis un combat jusqu'au `fin` donné. */
async function playSurprised(gm: Page, fin: 'turn' | 'round'): Promise<void> {
  const random = await gm.evaluateHandle(() => CONFIG.Dice.randomUniform);
  try {
    await gm.evaluate((id) => game.settings.set(id, 'injurySurprised', 'combat'), MODULE_ID);
    const count = await gm.evaluate(() => game.messages.size as number);
    await forceDice(gm, 0.01);
    await gm.evaluate((name) => game.actors.getName(name).rollInjury(), WORLD.character);
    const injury = await lastId(gm, count + 1);
    // 7 au d8 : Surprised.
    await forceDice(gm, 0.2);
    await openChat(gm);
    await gm.locator(`#chat [data-message-id="${injury}"] [data-action="apply"]`).click();
    await lastId(gm, count + 2);
    await expect.poll(() => state(gm).then((s) => s.injuries.length)).toBe(1);
    expect(await surprised(gm)).toBe(false);

    await gm.evaluate(async (name) => {
      const scene = game.scenes.active;
      const combat = await (globalThis as any).Combat.create({ scene: scene.id });
      const token = scene.tokens.getName(name);
      await combat.createEmbeddedDocuments('Combatant', [
        { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
      ]);
      await combat.activate();
      await combat.startCombat();
    }, WORLD.character);
    await expect.poll(() => surprised(gm)).toBe(true);

    await gm.evaluate(async (fin) => {
      const combat = game.combat;
      if (fin === 'round') return void (await combat.nextRound());
      await combat.setCurrentTurnFromCombatant(combat.turns[0]);
      await combat.nextTurn();
    }, fin);
    await expect.poll(() => surprised(gm)).toBe(false);

    // Le réglage inverse rend l'état à la blessure.
    await gm.evaluate((id) => game.settings.set(id, 'injurySurprised', 'injury'), MODULE_ID);
    await expect.poll(() => surprised(gm)).toBe(true);
  } finally {
    await gm.evaluate((original) => {
      CONFIG.Dice.randomUniform = original;
    }, random);
    await gm.evaluate(
      async ({ name, id }) => {
        await game.settings.set(id, 'injurySurprised', 'injury');
        for (const combat of [...game.combats]) await combat.delete();
        await ChatMessage.deleteDocuments([], { deleteAll: true });
        const actor = game.actors.getName(name);
        await actor.deleteEmbeddedDocuments(
          'Item',
          actor.items.filter((item: any) => item.type === 'injury').map((item: any) => item.id),
        );
      },
      { name: WORLD.character, id: MODULE_ID },
    );
  }
}

test('Surprised au début du combat, levé à la fin du premier round', async ({ gm }) => {
  await playSurprised(gm.page, 'round');
  expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
});

test('avec Advanced Encounters : levé à la fin du tour', async ({ gm }) => {
  try {
    await toggleEncounters(gm.page, true);
    await playSurprised(gm.page, 'turn');
    // Défaut connu d'Advanced Encounters : son hook prend le parent d'un effet pour un personnage, alors que celui
    // d'une blessure est un objet. L'état est posé quand même.
    const errors = moduleErrors(gm).filter(
      (error) => !error.includes('actor.getActiveTokens is not a function'),
    );
    expect(errors, 'erreurs du module chez le MJ').toEqual([]);
  } finally {
    await toggleEncounters(gm.page, false);
  }
});

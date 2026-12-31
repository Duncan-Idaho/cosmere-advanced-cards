// La carte de la zone d'une infusion (#170) : entrer sur un sol glissant par le déplacement du jeton, son test opposé et
// l'état ; le piège en une ligne. Foundry 14 seulement : sans régions, le socle n'annonce rien. Actions fictives.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chatCard, openChat } from './gestures';
import { endInfusions, rulesSettled, setAutomation } from './rules';
import { SYSTEM, WORLD } from './world';

const V14 = process.env.E2E_GENERATION === '14';
const SKILL = 'ath';

const action = (name: string, id: string, statuses: string[], test?: object) => ({
  name,
  type: 'action',
  system: {
    id,
    activation: { type: 'utility', cost: { type: 'act', value: 1 } },
  },
  effects: [
    {
      _id: `${id}0000000000000000`.replace(/-/g, '').slice(0, 16),
      name,
      transfer: false,
      statuses,
      flags: { [SYSTEM]: { apply: { target: 'targets', on: 'enter', ...(test && { test }) } } },
    },
  ],
  flags: { [SYSTEM]: { action: { infuses: { surge: SKILL, into: ['location'], zone: {} } } } },
});
const SLICK = action('Sol glissant (essai)', 'e2eglisse', ['prone'], {
  skill: 'agi',
  versus: SKILL,
});
const TRAP = action('Piège (essai)', 'e2epiege', ['immobilized']);

/** Deux cases de côté. */
const ZONE = { x: 1000, y: 300 };
const INSIDE = { x: 1000, y: 300 };
const OUTSIDE = { x: 700, y: 300 };

/** L'auteur infuse une zone déjà placée (son `docs/api.md`, § 11). */
const place = (gm: Page, author: string, item: object) =>
  gm.evaluate(
    async ({ id, author, item, zone, skill }) => {
      const actor = game.actors.getName(author);
      await actor.update({ [`system.skills.${skill}.rank`]: 3 });
      const [created] = await actor.createEmbeddedDocuments('Item', [item]);
      const [region] = await game.scenes.active.createEmbeddedDocuments('Region', [
        {
          name: created.name,
          shapes: [{ type: 'rectangle', ...zone, width: 200, height: 200 }],
          visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
        },
      ]);
      const result = await game.modules.get(id).api.infusions.infuse(actor, {
        surge: skill,
        origin: created.uuid,
        into: { location: created.name, zone: region },
        points: 2,
      });
      if (!result.ok) throw new Error(`pose refusée : ${result.refused}`);
    },
    { id: SYSTEM, author, item, zone: ZONE, skill: SKILL },
  );

/** Le jeton marche jusque-là, chez qui le déplace. */
const walk = (page: Page, name: string, at: { x: number; y: number }) =>
  page.evaluate(
    async ({ name, at }) => {
      const token = game.scenes.active.tokens.getName(name);
      await token.update(at);
      await token.object?.movementAnimationPromise;
    },
    { name, at },
  );

const cards = (page: Page) =>
  page.evaluate(() =>
    game.messages.contents
      .filter((message: any) => message.content.includes('cac-infusion-zone'))
      .map((message: any) => message.id as string),
  );

const isProne = (page: Page, name: string) =>
  page.evaluate((name) => game.actors.getName(name).statuses.has('prone') as boolean, name);

/** Le dé de la page : 0.99 donne 1, 0.01 donne 20 (`CONFIG.Dice.randomUniform`). */
const dice = (page: Page, uniform: number) =>
  page.evaluate((value) => {
    const config = (window as any).CONFIG.Dice;
    (window as any).cacRandom ??= config.randomUniform;
    config.randomUniform = () => value;
  }, uniform);

// La région part avec son infusion : le socle la retire chez le MJ.
const tidy = async (gm: Page, player: Page) => {
  await endInfusions(gm, player);
  await expect.poll(() => gm.evaluate(() => game.scenes.active.regions.size as number)).toBe(0);
};

test.describe('Foundry 14', () => {
  test.skip(!V14, 'les régions de scène que le socle lit sont celles de Foundry 14');

  test.afterEach(async ({ gm, player }) => {
    await tidy(gm.page, player.page);
  });

  test('sol glissant : entrer, sortir, rentrer ; test raté, à terre en auto ; auteur adversaire tu', async ({
    gm,
    player,
  }) => {
    await setAutomation(gm.page, 'auto');
    await walk(gm.page, WORLD.character, OUTSIDE);
    await place(gm.page, WORLD.adversary, SLICK);
    await openChat(player.page);

    await walk(player.page, WORLD.character, INSIDE);
    await expect.poll(() => cards(player.page)).toHaveLength(1);
    const [first] = (await cards(player.page)) as [string];
    const card = chatCard(player.page, first);
    await expect(card).not.toContainText(WORLD.adversary);

    // Bouger dans la zone : rien de plus.
    await walk(player.page, WORLD.character, { x: 1100, y: 300 });
    await rulesSettled(gm.page, player.page);
    expect(await cards(player.page)).toHaveLength(1);

    // Son 1 contre le 1 + rangs de l'auteur, lancé par sa page : il tombe.
    await dice(player.page, 0.99);
    await card.locator('.cac-infusion-zone-test').click();
    const roll = player.page.locator('dialog.roll-configuration');
    await roll.locator('[data-action="submit"]').click();
    await expect(roll).toHaveCount(0);
    await expect.poll(() => isProne(gm.page, WORLD.character)).toBe(true);
    await expect(card).toContainText(/Prone|à terre/);
    await expect(card.locator('button')).toHaveCount(0);
    // Le jet de l'auteur ne le nomme pas chez le joueur.
    await expect(player.page.locator('#chat .chat-log')).not.toContainText(WORLD.adversary);

    await walk(player.page, WORLD.character, OUTSIDE);
    await walk(player.page, WORLD.character, INSIDE);
    await expect.poll(() => cards(player.page)).toHaveLength(2);
  });

  test('sol glissant : un groupe déplacé d’un geste, une carte chacun ; en manuel, le bouton met à terre', async ({
    gm,
    player,
  }) => {
    await setAutomation(gm.page, 'manual');
    await walk(gm.page, WORLD.character, OUTSIDE);
    await walk(gm.page, WORLD.ally, { x: 700, y: 400 });
    await place(gm.page, WORLD.adversary, SLICK);
    await openChat(player.page);

    await gm.page.evaluate(
      async (moves) => {
        const scene = game.scenes.active;
        await scene.updateEmbeddedDocuments(
          'Token',
          moves.map(([name, x, y]) => ({ _id: scene.tokens.getName(name).id, x, y })),
        );
      },
      [
        [WORLD.character, 1000, 300],
        [WORLD.ally, 1000, 400],
      ] as const,
    );
    await expect.poll(() => cards(gm.page)).toHaveLength(2);

    const speaker = await gm.page.evaluate(
      (name) =>
        game.messages.contents.find(
          (message: any) =>
            message.content.includes('cac-infusion-zone') && message.speaker.alias === name,
        )!.id as string,
      WORLD.character,
    );
    const card = chatCard(player.page, speaker);
    await dice(player.page, 0.99);
    await card.locator('.cac-infusion-zone-test').click();
    await player.page.locator('dialog.roll-configuration [data-action="submit"]').click();
    const apply = card.locator('.cac-infusion-zone-apply');
    await expect(apply).toBeVisible();
    expect(await isProne(gm.page, WORLD.character)).toBe(false);
    await apply.click();
    await expect.poll(() => isProne(gm.page, WORLD.character)).toBe(true);
    await expect(card.locator('button')).toHaveCount(0);
  });

  test('piège : l’état posé par le socle, une ligne sans l’auteur', async ({ gm, player }) => {
    await setAutomation(gm.page, 'auto');
    await walk(gm.page, WORLD.character, OUTSIDE);
    await place(gm.page, WORLD.adversary, TRAP);
    await openChat(player.page);

    await walk(player.page, WORLD.character, INSIDE);
    await expect.poll(() => cards(player.page)).toHaveLength(1);
    const [id] = (await cards(player.page)) as [string];
    await expect(chatCard(player.page, id)).toContainText(WORLD.character);
    await expect(chatCard(player.page, id)).not.toContainText(WORLD.adversary);
    await expect(chatCard(player.page, id).locator('button')).toHaveCount(0);
  });
});

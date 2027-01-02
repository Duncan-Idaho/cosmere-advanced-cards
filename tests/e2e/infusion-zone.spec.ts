// La carte de la zone d'une infusion (#170) : entrer sur un sol glissant par le déplacement du jeton, son test opposé et
// l'état ; le piège en une ligne. Foundry 14 seulement : sans régions, le socle n'annonce rien. Actions fictives.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chatCard, openChat, tokenPoint } from './gestures';
import { endInfusions, rulesSettled, setAutomation, startCombat } from './rules';
import { fermerFenetres } from './kit/foundry.mjs';
import { ENCOUNTERS, SYSTEM, WORLD } from './world';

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

/** Le jeton est glissé à la souris hors de la zone. */
async function dragOut(page: Page, name: string): Promise<void> {
  // Au premier chargement, Advanced Encounters montre ses notes de version par-dessus le jeton.
  await fermerFenetres(page);
  await page.evaluate(() => {
    canvas.tokens.activate();
    // Seul ce jeton est glissé : un autre resté sélectionné partirait avec lui.
    canvas.tokens.releaseAll();
  });
  let from = { x: 0, y: 0 };
  await expect(async () => {
    from = await tokenPoint(page, name);
    // De hors du jeton : Foundry ne voit que l'entrée du pointeur.
    await page.mouse.move(from.x, from.y - 150);
    await page.mouse.move(from.x, from.y, { steps: 5 });
    await page.waitForFunction((name) => canvas.tokens.hover?.name === name, name, {
      timeout: 2_000,
    });
  }).toPass({ timeout: 30_000 });
  const distance = await page.evaluate(
    ({ name, x }) =>
      (x - game.scenes.active.tokens.getName(name).x) * (canvas.stage.scale.x as number),
    { name, x: OUTSIDE.x },
  );
  await page.mouse.down();
  await page.mouse.move(from.x + distance, from.y, { steps: 15 });
  await page.mouse.up();
}

const isInZone = (page: Page, name: string) =>
  page.evaluate((name) => {
    const scene = game.scenes.active;
    return scene.tokens.getName(name).testInsideRegion(scene.regions.contents[0]) as boolean;
  }, name);

/** Le combattant dont c'est le tour n'a plus ni action ni mouvement. */
const spendAll = (gm: Page) =>
  gm.evaluate(async (id) => {
    const { combatant } = game.combat;
    const [base, ...others] = foundry.utils.deepClone(combatant.flags[id].actionsAvailableGroups);
    await combatant.update({
      flags: {
        [id]: {
          actionsAvailableGroups: [{ ...base, remaining: 0, used: base.max }, ...others],
          remainingMovementFromLastAction: { walk: 0, swim: 0, fly: 0, blink: 0 },
        },
      },
    });
  }, ENCOUNTERS);

/** Ses actions, puis sa marche. */
const left = (page: Page) =>
  page.evaluate((id) => {
    const flags = game.combat.combatant.flags[id];
    return [
      flags.actionsAvailableGroups[0].remaining as number,
      flags.remainingMovementFromLastAction.walk as number,
    ];
  }, ENCOUNTERS);

/** Au-delà, un déplacement relancé ne finit pas. */
const MOVES_LIMIT = 10;

/**
 * Coupe par une erreur un déplacement relancé sans fin : la page figée bloquerait tout le banc au lieu de faire échouer
 * l'essai. Rend de quoi arrêter, et combien de déplacements ont été demandés.
 */
async function limitMoves(page: Page): Promise<() => Promise<number>> {
  await page.evaluate((limit) => {
    const proto = (window as any).CONFIG.Token.documentClass.prototype;
    const { move } = proto;
    const own = Object.hasOwn(proto, 'move');
    let moves = 0;
    proto.move = function (...args: unknown[]) {
      if (++moves > limit) throw new Error('déplacement relancé sans fin');
      return move.apply(this, args);
    };
    (window as any).cacMoves = () => {
      if (own) proto.move = move;
      else delete proto.move;
      return moves;
    };
  }, MOVES_LIMIT);
  return () => page.evaluate(() => (window as any).cacMoves() as number);
}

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

    // Hors rencontre, rien ne retient le jeton.
    await dragOut(player.page, WORLD.character);
    await expect.poll(() => isInZone(gm.page, WORLD.character)).toBe(false);
  });

  // Sortir sans action ni mouvement restants : Advanced Encounters 2.0.1 et 2.0.2 relançaient le déplacement sans fin, et
  // la page se figeait (#198).
  for (const role of ['MJ', 'joueur'] as const) {
    for (const [title, item, freed] of [
      ['du piège, encore pris', TRAP, false],
      ['du piège, libéré', TRAP, true],
      ['du sol glissant', SLICK, false],
    ] as const) {
      test(
        `rencontre, plus d’action : sortir ${title}, en ${role}`,
        { tag: '@encounters' },
        async ({ gm, player }) => {
          const [page, name, author] =
            role === 'MJ'
              ? [gm.page, WORLD.adversary, WORLD.character]
              : [player.page, WORLD.character, WORLD.adversary];
          await setAutomation(gm.page, 'auto');
          await walk(gm.page, name, OUTSIDE);
          await place(gm.page, author, item);
          await startCombat(gm.page, [name]);
          await gm.page.evaluate(async () => {
            await game.combat.update({ turn: 0 });
            await game.combat.combatant.onTurnStart?.();
          });
          await walk(page, name, INSIDE);
          await expect.poll(() => cards(gm.page)).toHaveLength(1);
          const held = () =>
            gm.page.evaluate(
              (name) => game.actors.getName(name).statuses.has('immobilized') as boolean,
              name,
            );
          await expect.poll(held).toBe(item === TRAP);
          if (freed) {
            await gm.page.evaluate(
              (name) => game.actors.getName(name).toggleStatusEffect('immobilized') as unknown,
              name,
            );
            await expect.poll(held).toBe(false);
          }
          await rulesSettled(gm.page, player.page);
          await spendAll(gm.page);
          await expect.poll(() => left(page)).toEqual([0, 0]);

          const stop = await limitMoves(page);
          try {
            await dragOut(page, name);
            await expect.poll(() => isInZone(gm.page, name)).toBe(false);
            await rulesSettled(gm.page, player.page);
          } finally {
            expect(await stop()).toBeLessThanOrEqual(MOVES_LIMIT);
          }
        },
      );
    }
  }
});

// Les illusions et objets animés (#171) : le placement et son abandon, l'image au début du tour, l'attaque depuis
// l'auteur, la fin à 0 santé, et l'illusion d'un PNJ que la discussion ne trahit pas. Actions fictives, Athletics tient
// lieu de surge.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { chatCard, openChat, target } from './gestures';
import { button, invested, made, zone } from './infusing';
import { endInfusions, rulesSettled, setAutomation, startCombat, takeTurn } from './rules';
import { SYSTEM, WORLD } from './world';

const LIGHT = 'Illusion d’essai';
const SOLID = 'Illusion solide d’essai';
const CRATE = 'Illumination: Simple Illusion';
const NEUTRAL = 'icons/svg/mystery-man.svg';

const action = (name: string, id: string, token: object) => ({
  name,
  type: 'action',
  system: {
    id,
    activation: {
      type: 'utility',
      cost: { type: 'act', value: 1 },
      consumption: [
        {
          type: 'resource',
          resource: 'inv',
          value: { min: 1, max: 5, actual: 2 },
          matchDocument: {
            steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
          },
        },
      ],
    },
  },
  flags: {
    [SYSTEM]: {
      action: { infuses: { surge: 'ath', into: ['character'], more: { ranks: 'ath' }, token } },
    },
  },
});

/** Les actions, 5 d'investiture et le rang 3 de la surge d'essai. */
async function prepare(gm: Page, player: Page, author: string): Promise<void> {
  await setAutomation(gm, 'manual', { 'infusion.place': 'auto' });
  await gm.evaluate(
    async ({ id, author, items, crate }) => {
      const actor = game.actors.getName(author);
      const pack = await game.packs.get(`${id}.actions`).getDocuments();
      const simple = pack.find(({ name }: any) => name === crate).toObject();
      await actor.update({
        'system.skills.ath.rank': 3,
        'system.skills.ill.rank': 2,
        'system.resources.inv': { value: 5, max: { override: 5, useOverride: true } },
      });
      await actor.createEmbeddedDocuments('Item', [...items, simple]);
    },
    {
      id: SYSTEM,
      author,
      crate: CRATE,
      items: [action(LIGHT, 'e2e-light', {}), action(SOLID, 'e2e-solid', { solid: 'ath' })],
    },
  );
  await settled(gm, player);
}

const design = (page: Page) => page.locator('.ces-picture-window');

/** L'usage, jusqu'à la fenêtre du socle ; rend la carte de l'action. */
async function use(page: Page, author: string, item: string): Promise<string> {
  await page.evaluate(
    ({ author, item }) => {
      const actor = game.actors.getName(author);
      void actor.useItem(actor.items.getName(item));
    },
    { author, item },
  );
  const consume = page.locator('.item-consume');
  await consume.locator('input[type="number"]').fill('2');
  await consume.locator('input[type="number"]').blur();
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
  await expect(design(page)).toHaveCount(1);
  return page.evaluate(
    ({ author, item }) => {
      const { uuid } = game.actors.getName(author).items.getName(item);
      return game.messages.contents.findLast(
        (message: any) => message.getFlag('cosmere-rpg', 'message.item') === uuid,
      ).id as string;
    },
    { author, item },
  );
}

async function compose(page: Page, fields: Record<string, string> = {}): Promise<void> {
  for (const [name, value] of Object.entries(fields)) {
    await design(page).locator(`[name="${name}"]`).fill(value);
  }
  await design(page).locator('[data-action="ok"]').click();
  await expect(design(page)).toHaveCount(0);
}

/** L'image du socle suit la souris ; celle d'un clic d'avant, encore là un instant, ne compte pas. */
const following = (page: Page) =>
  page.evaluate(() =>
    canvas.interface.children.some(
      (child: any) => child.constructor === (globalThis as any).PIXI.Sprite && !child.e2eUsed,
    ),
  );

/** Un clic à ce point de la scène. */
async function place(page: Page, x: number, y: number): Promise<void> {
  await expect.poll(() => following(page)).toBe(true);
  await page.evaluate(() => {
    for (const child of canvas.interface.children) (child as any).e2eUsed = true;
  });
  const at = await page.evaluate(
    ([x, y]) => {
      const point = canvas.clientCoordinatesFromCanvas({ x, y });
      return { x: point.x as number, y: point.y as number };
    },
    [x, y] as const,
  );
  await page.mouse.move(at.x - 30, at.y - 30);
  await page.mouse.move(at.x, at.y, { steps: 5 });
  await page.mouse.click(at.x, at.y);
}

const figureHealth = (page: Page) =>
  page.evaluate(
    (id) =>
      game.actors.find((actor: any) => actor.flags[id]?.infusion)?.system.resources.hea
        .value as number,
    SYSTEM,
  );
const infusionCards = (page: Page) =>
  page.locator('#chat .chat-log li.chat-message .cac-infusion-card');
/** Ce que cette page montre de la discussion : le journal affiché, pas les droits que Foundry en dit. */
const visible = (page: Page) =>
  page.locator('#chat .chat-log li.chat-message:visible').allInnerTexts();

test.afterEach(async ({ gm, player }) => {
  for (const { page } of [gm, player])
    if (await following(page)) await page.keyboard.press('Escape');
  await endInfusions(gm.page, player.page);
});

test('placement annulé : rien de dépensé ; placé : la carte puis le tour montrent le jeton', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, WORLD.character);
  await openChat(player.page);
  const cancelled = await use(player.page, WORLD.character, LIGHT);
  await compose(player.page);
  await expect.poll(() => following(player.page)).toBe(true);
  await player.page.keyboard.press('Escape');
  await expect(zone(player.page, cancelled)).toContainText('Nothing was created');
  await expect.poll(() => invested(gm.page)).toBe(5);
  expect(await made(gm.page)).toEqual([]);

  const used = await use(player.page, WORLD.character, LIGHT);
  await compose(player.page, { name: 'Ours', count: '3' });
  // Assez bas : les notifications du socle, en haut, prendraient le clic.
  for (const x of [850, 950, 1050]) await place(player.page, x, 650);
  await expect(zone(player.page, used)).toContainText('Ours × 3');
  await expect(zone(player.page, used).locator('img')).toHaveAttribute('src', new RegExp(NEUTRAL));
  await expect(button(zone(player.page, used), 'attack')).toHaveCount(0);
  await expect(button(zone(gm.page, used), 'move')).toHaveCount(0);
  await expect.poll(() => invested(gm.page)).toBe(3);

  await startCombat(gm.page, [WORLD.character, WORLD.adversary]);
  await rulesSettled(gm.page, player.page);
  await takeTurn(gm.page, WORLD.character);
  await rulesSettled(gm.page, player.page);
  const turn = infusionCards(player.page).filter({ hasText: 'Infusions of' });
  await expect(turn).toContainText('Ours × 3');
  await expect(turn.locator('img.cac-infusion-look')).toHaveAttribute('src', new RegExp(NEUTRAL));

  // « Annuler » rend tout ; la fin se dit une fois, pas une par jeton.
  await button(zone(player.page, used), 'undo').click();
  await expect.poll(() => invested(gm.page)).toBe(5);
  await settled(gm.page, player.page);
  await expect(infusionCards(player.page).filter({ hasText: 'has ended' })).toHaveCount(1);
});

test('illusion solide : elle attaque depuis l’auteur ; à 0 santé, un bouton la finit', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, WORLD.character);
  await openChat(player.page);
  const used = await use(player.page, WORLD.character, SOLID);
  await compose(player.page, { name: 'Ours' });
  await place(player.page, 1050, 350);
  await expect(zone(player.page, used)).toContainText('Ours');
  expect(await figureHealth(gm.page)).toBe(15);

  await target(player.page, WORLD.adversary);
  await button(zone(player.page, used), 'attack').click();
  await player.page.locator('.cac-ask-window [data-action="keen"]').click();
  const roll = player.page.locator('dialog.roll-configuration, .application.roll-configuration');
  await roll.locator('[data-action="submit"]').first().click();
  await expect(roll).toHaveCount(0);
  const last = () =>
    player.page.evaluate(() => {
      const message = game.messages.contents.at(-1);
      return {
        id: message.id as string,
        speaker: message.speaker.alias as string,
        skill: message.d20Rolls?.[0]?.options.data.skill.id as string,
        damage: message.damageRolls?.[0]?.formula as string,
        type: message.damageRolls?.[0]?.options.damageType as string,
      };
    });
  await expect.poll(async () => (await last()).damage).toContain('2d8');
  const { id, ...attack } = await last();
  expect(attack).toMatchObject({ speaker: WORLD.character, skill: 'ath', type: 'keen' });
  await expect(chatCard(gm.page, id)).toContainText('Ours: attack');

  await gm.page.evaluate(async (id) => {
    const figure = game.actors.find((actor: any) => actor.flags[id]?.infusion);
    await figure.applyDamage([{ amount: 20, type: 'impact' }]);
  }, SYSTEM);
  await rulesSettled(gm.page, player.page);
  await expect(gm.page.locator('.cac-zero-health')).toHaveCount(0);
  const broken = infusionCards(player.page).filter({ hasText: '0 health' });
  await button(broken, 'break').click();
  await expect.poll(() => made(gm.page)).toEqual([]);
  await expect(infusionCards(player.page).filter({ hasText: 'is destroyed' })).toHaveCount(1);
  expect(await invested(gm.page)).toBe(3);
});

test('illusion d’un PNJ : la discussion du joueur n’en dit rien, de la création à la fin', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, WORLD.adversary);
  await openChat(player.page);
  await openChat(gm.page);
  const before = await visible(player.page);
  const used = await use(gm.page, WORLD.adversary, SOLID);
  await compose(gm.page, { name: 'Ours' });
  await place(gm.page, 1050, 350);
  await expect(zone(gm.page, used)).toContainText('Ours');

  await button(zone(gm.page, used), 'attack').click();
  await gm.page.locator('.cac-ask-window [data-action="impact"]').click();
  const roll = gm.page.locator('dialog.roll-configuration, .application.roll-configuration');
  await roll.locator('[data-action="submit"]').first().click();
  await expect(roll).toHaveCount(0);
  await startCombat(gm.page, [WORLD.adversary, WORLD.character]);
  await rulesSettled(gm.page, player.page);
  await takeTurn(gm.page, WORLD.adversary);
  await rulesSettled(gm.page, player.page);
  await expect(
    infusionCards(gm.page).filter({ hasText: 'Infusions of' }).locator('.cac-infusion-attack'),
  ).toHaveCount(1);
  // Un redessin ne fait pas paraître chez lui les cartes du MJ.
  expect(await visible(player.page)).toEqual(before);
  await endInfusions(gm.page, player.page);
  await expect(infusionCards(gm.page).filter({ hasText: 'has ended' })).toHaveCount(1);
  await settled(gm.page, player.page);
  expect(await visible(player.page)).toEqual(before);

  // Sans défenses, l'illusion de lumière se trahirait sur la carte de qui l'attaque.
  await use(gm.page, WORLD.adversary, LIGHT);
  await compose(gm.page, { name: 'Loup' });
  await place(gm.page, 1050, 350);
  await expect.poll(async () => (await made(gm.page, WORLD.adversary)).length).toBe(1);
  await settled(gm.page, player.page);
  // Le journal a pris le clavier.
  await player.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await target(player.page, 'Loup');
  await player.page.evaluate(async (name) => {
    await game.actors.getName(name).rollSkill('ath', { configurable: false });
  }, WORLD.character);
  const row = (page: Page) =>
    page.locator('#chat .chat-log li.target', { hasText: 'Loup' }).first().locator('.result');
  await expect(row(gm.page).first()).toContainText('0');
  await expect(row(player.page).first()).toHaveText(/^\s*[1-9]\d*\s*$/);
});

test('illusion simple sans image : la carte le dit, et rend l’investiture', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, player.page, WORLD.character);
  await openChat(player.page);
  const used = await use(player.page, WORLD.character, CRATE);
  await compose(player.page);
  await expect.poll(() => following(player.page)).toBe(true);
  await player.page.keyboard.press('Escape');
  await expect(zone(player.page, used)).toContainText('Not on the map');
  await button(zone(player.page, used), 'undo').click();
  await expect.poll(() => invested(gm.page)).toBe(5);

  const again = await use(player.page, WORLD.character, CRATE);
  await compose(player.page);
  await place(player.page, 1050, 350);
  await expect(zone(player.page, again).locator('img')).toHaveAttribute('src', /object-crate/);
  await expect(zone(player.page, again)).not.toContainText('Not on the map');
});

test(
  'vrai objet animé du livre : placé, il attaque par la Tension de l’auteur',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    await prepare(gm.page, player.page, WORLD.character);
    // Le talent, reconnu par ce que le socle dit de son action ; rien de son contenu n'est ici.
    const uuid = await gm.page.evaluate(
      async ({ id, name }) => {
        const { catalog } = game.modules.get(id).api;
        const actor = game.actors.getName(name);
        const isAnimation = (item: any) => {
          const infuses = item.type === 'action' && catalog.find(item)?.infuses;
          return !!infuses && infuses.surge === 'tsn' && !!infuses.token?.solid;
        };
        const inside = (item: any): any[] => [
          item,
          ...[...(item.items ?? [])].flatMap((one: any) => inside(one)),
        ];
        for (const pack of game.packs) {
          const { packageName, type } = pack.metadata;
          if (packageName !== 'cosmere-rpg-stormlight-handbook' || type !== 'Item') continue;
          for (const item of await pack.getDocuments()) {
            if (!inside(item).some(isAnimation)) continue;
            const [own] = await actor.createEmbeddedDocuments('Item', [item.toObject()]);
            await actor.update({ 'system.skills.tsn.rank': 2 });
            return inside(own).find(isAnimation).uuid as string;
          }
        }
        throw new Error('objet animé absent du Handbook');
      },
      { id: SYSTEM, name: WORLD.character },
    );
    await settled(gm.page, player.page);
    await openChat(player.page);
    await player.page.evaluate(
      ({ name, uuid }) =>
        void game.actors.getName(name).useItem((globalThis as any).fromUuidSync(uuid)),
      { name: WORLD.character, uuid },
    );
    await player.page.locator('.item-consume [data-action="continue"]').click();
    await compose(player.page, { name: 'Corde' });
    await place(player.page, 1050, 650);
    await expect.poll(async () => (await made(gm.page))[0]?.[0]).toBe('Corde');
    expect(await figureHealth(gm.page)).toBe(10);
    await player.page.locator('#chat .chat-log .cac-infusion-attack').last().click();
    const roll = player.page.locator('dialog.roll-configuration, .application.roll-configuration');
    await roll.locator('[data-action="submit"]').first().click();
    const formula = () =>
      gm.page.evaluate(
        () => game.messages.contents.at(-1).damageRolls?.[0]?.formula as string | undefined,
      );
    await expect.poll(formula).toContain('2d6');
  },
);

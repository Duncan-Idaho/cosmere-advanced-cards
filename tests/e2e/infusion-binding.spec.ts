// *Binding Strike* et *Binding Shot* (#176), par les gestes du joueur et du MJ : la frappe depuis la fiche, les dégâts
// infligés par le cœur de la carte, puis « Infuser » et « Réinfuser ». Talents d'essai portant le `system.id` des vrais.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { applyDamage, chatCard, openChat, target, targetNames, useFromSheet } from './gestures';
import { endInfusions } from './rules';
import { MODULE_ID, SYSTEM, WORLD } from './world';

const SPEAR = 'Épieu d’essai';
const LASHING = 'ces-adhesion-full-lashing';
const INVESTED = 5;
const FOCUS = 4;

/** L'arme, le talent, l'action d'Adhesion du socle, l'investiture et le focus de l'auteur. */
const prepare = (gm: Page, author: string = WORLD.character, talent = 'binding-strike') =>
  gm.evaluate(
    async ({ author, talent, spear, lashing, invested, focus, id }) => {
      const actor = game.actors.getName(author);
      const actions = await game.packs.get(`${id}.actions`).getDocuments();
      const action = actions.find((item: any) => item.system.id === lashing);
      if (!actor.items.some((item: any) => item.system.id === lashing)) {
        await actor.createEmbeddedDocuments('Item', [action.toObject()]);
      }
      await actor.createEmbeddedDocuments('Item', [
        { name: 'Binding Strike', type: 'talent', system: { id: talent } },
        {
          name: spear,
          type: 'weapon',
          system: {
            id: 'e2e-spear',
            equipped: true,
            equip: { hand: 'main_hand' },
            attack: { type: 'melee' },
            strike: { skill: 'lwp' },
            damage: { formula: '1d4', type: 'keen' },
          },
        },
      ]);
      await actor.update({
        'system.resources.inv': { value: invested, max: { override: invested, useOverride: true } },
        'system.resources.foc.max.override': focus,
        'system.resources.foc.value': focus,
      });
    },
    {
      author,
      talent,
      spear: SPEAR,
      lashing: LASHING,
      invested: INVESTED,
      focus: FOCUS,
      id: SYSTEM,
    },
  );

const resources = (page: Page, name: string = WORLD.character) =>
  page.evaluate((name) => {
    const { inv, foc } = game.actors.getName(name).system.resources;
    return [inv.value as number, foc.value as number];
  }, name);

const made = (page: Page) =>
  page.evaluate(
    ({ id, name }) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ carrier, points }: any) => [carrier.name, points]),
    { id: SYSTEM, name: WORLD.character },
  );

const zone = (page: Page, id: string) => chatCard(page, id).locator('.cac-binding');
const window = (page: Page) => page.locator('.cac-binding-window');

async function strike(page: Page, gm: Page): Promise<string> {
  // La touche T bascule : la cible reste d'une frappe à l'autre.
  if (!(await targetNames(page)).length) await target(page, WORLD.adversary);
  const attack = await useFromSheet(page, SPEAR);
  await applyDamage(gm, attack, { graze: false });
  await openChat(page);
  return attack;
}

async function validate(page: Page): Promise<void> {
  await window(page).locator('button[data-action="ok"]').click();
  await expect(window(page)).toHaveCount(0);
}

test.afterEach(async ({ gm }) => endInfusions(gm.page));

test('infuser après les dégâts, puis réinfuser à la touche suivante', async ({ gm, player }) => {
  await prepare(gm.page);
  await settled(gm.page, player.page);

  const first = await strike(player.page, gm.page);
  await expect(zone(player.page, first)).toContainText(WORLD.adversary);
  await expect(zone(player.page, first).locator('.cac-binding-reinfuse')).toHaveCount(0);
  await zone(player.page, first).locator('.cac-binding-infuse').click();
  await window(player.page).locator('[name="points"]').fill('2');
  await window(player.page).locator('[name="cost"][value="focus"]').check();
  await validate(player.page);
  await expect.poll(() => made(gm.page)).toEqual([[WORLD.adversary, 2]]);
  await expect.poll(() => resources(player.page)).toEqual([INVESTED - 2, FOCUS - 2]);
  await expect(zone(player.page, first)).toHaveCount(0);
  await expect
    .poll(() =>
      gm.page.evaluate(
        (name) => game.actors.getName(name).statuses.has('immobilized') as boolean,
        WORLD.adversary,
      ),
    )
    .toBe(true);

  const second = await strike(player.page, gm.page);
  await expect(zone(player.page, second).locator('button')).toHaveCount(2);
  await zone(player.page, second).locator('.cac-binding-reinfuse').click();
  await validate(player.page);
  await expect.poll(() => made(gm.page)).toEqual([[WORLD.adversary, 3]]);
  await expect.poll(() => resources(player.page)).toEqual([INVESTED - 3, FOCUS - 2]);
  await expect(zone(player.page, second)).toHaveCount(0);
});

test('« Ce qui est collé » rempli : la cible porte l’infusion et Immobilized, le texte est sur la carte', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  await settled(gm.page, player.page);
  const attack = await strike(player.page, gm.page);
  await zone(player.page, attack).locator('.cac-binding-infuse').click();
  await window(player.page).locator('[name="extra"]').fill('sa botte');
  await window(player.page).locator('[name="cost"][value="focus"]').check();
  await validate(player.page);
  await expect.poll(() => made(gm.page)).toEqual([[WORLD.adversary, 1]]);
  await expect
    .poll(() =>
      gm.page.evaluate(
        (name) => game.actors.getName(name).statuses.has('immobilized') as boolean,
        WORLD.adversary,
      ),
    )
    .toBe(true);
  await expect(player.page.locator('#chat .chat-message').last()).toContainText('sa botte');
});

test('réglage coupé : pas de « Réinfuser » ; effleurement : rien', async ({ gm, player }) => {
  await prepare(gm.page);
  await gm.page.evaluate(
    async ({ id, module, name, target, lashing }) => {
      await game.settings.set(module, 'bindingReinfuse', false);
      const actor = game.actors.getName(name);
      const origin = actor.items.find((item: any) => item.system.id === lashing).uuid;
      await game.modules.get(id).api.infusions.infuse(actor, {
        surge: 'adh',
        points: 1,
        into: game.actors.getName(target),
        origin,
      });
    },
    {
      id: SYSTEM,
      module: MODULE_ID,
      name: WORLD.character,
      target: WORLD.adversary,
      lashing: LASHING,
    },
  );
  await settled(gm.page, player.page);

  await target(player.page, WORLD.adversary);
  const grazed = await useFromSheet(player.page, SPEAR);
  await applyDamage(gm.page, grazed, { graze: true });
  await settled(gm.page, player.page);
  await expect(zone(player.page, grazed)).toHaveCount(0);

  const hit = await strike(player.page, gm.page);
  await expect(zone(player.page, hit).locator('.cac-binding-infuse')).toBeVisible();
  await expect(zone(player.page, hit).locator('.cac-binding-reinfuse')).toHaveCount(0);
});

test('auteur adversaire : le joueur n’a ni bouton ni ligne', async ({ gm, player }) => {
  await prepare(gm.page, WORLD.adversary);
  await settled(gm.page, player.page);
  await target(gm.page, WORLD.character);
  const attack = await useFromSheet(gm.page, SPEAR, { actorName: WORLD.adversary });
  await applyDamage(gm.page, attack, { graze: false, target: WORLD.character });
  await openChat(gm.page);
  await expect(zone(gm.page, attack).locator('.cac-binding-infuse')).toBeVisible();
  await settled(gm.page, player.page);
  await openChat(player.page);
  await expect(zone(player.page, attack)).toHaveCount(0);
});

test(
  'les talents du Handbook portent les identifiants attendus',
  { tag: '@handbook' },
  async ({ gm }) => {
    const found = await gm.page.evaluate(async () => {
      const ids: string[] = [];
      for (const pack of game.packs) {
        if (pack.metadata.packageName !== 'cosmere-rpg-stormlight-handbook') continue;
        if (pack.documentName !== 'Item') continue;
        for (const item of await pack.getDocuments()) {
          if (item.type === 'talent' && /^Binding (Strike|Shot)$/.test(item.name)) {
            ids.push(item.system.id as string);
          }
        }
      }
      return ids.sort();
    });
    expect(found).toEqual(['binding-shot', 'binding-strike']);
  },
);

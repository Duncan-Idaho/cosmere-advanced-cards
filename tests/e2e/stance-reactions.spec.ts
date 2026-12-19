// Réactions de posture (#39) : le joueur prend sa posture depuis la fiche, le MJ attaque, le joueur et le MJ cliquent
// les boutons de la carte. L'attaque du MJ passe par l'API : le geste essayé est celui des boutons.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { join, leave, moduleErrors, waitForReady } from './foundry';
import { openChat, tokenPoint } from './gestures';
import { MODULE_ID, WORLD } from './world';

/** Un personnage en posture que le joueur ne possède pas. */
const OTHER = 'Tiers d’essai';

async function prepare(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ world, other }) => {
      const byName = async (pack: string, name: string) => {
        const collection = game.packs.get(pack);
        const entry = (await collection.getIndex()).find((item: any) => item.name === name);
        if (!entry) throw new Error(`absent de ${pack} : ${name}`);
        return (await collection.getDocument(entry._id)).toObject();
      };
      const character = game.actors.getName(world.character);
      await character.createEmbeddedDocuments('Item', [
        await byName('cosmere-rpg.heroic-paths', 'Ironstance'),
        await byName('cosmere-rpg.heroic-paths', 'Vinestance'),
        await byName('cosmere-rpg.actions', 'Reactive Strike'),
      ]);
      await character.update({ 'system.resources.foc.value': 2 });

      const adversary = game.actors.getName(world.adversary);
      await adversary.createEmbeddedDocuments('Item', [
        await byName('cosmere-rpg.items', 'Longsword'),
      ]);
      await adversary.update({
        'system.resources.foc.max.override': 8,
        'system.resources.foc.max.useOverride': true,
        'system.resources.foc.value': 8,
      });

      const third = await (globalThis as any).Actor.create({ name: other, type: 'character' });
      await third.setFlag('cosmere-rpg', 'mode.stance', 'ironstance');
    },
    { world: WORLD, other: OTHER },
  );
}

async function restore(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ world, other, id }) => {
      await game.settings.set(id, 'stanceReactions', true);
      await game.actors.getName(other).delete();
      for (const name of [world.character, world.adversary]) {
        const actor = game.actors.getName(name);
        await actor.deleteEmbeddedDocuments(
          'Item',
          actor.items.map((item: any) => item.id),
        );
      }
      const character = game.actors.getName(world.character);
      await character.unsetFlag('cosmere-rpg', 'mode.stance');
      await character.update({
        'system.defenses.phy.useOverride': false,
        'system.resources.foc.value': 0,
      });
      await game.actors.getName(world.adversary).update({
        'system.defenses.cog.useOverride': false,
        'system.resources.foc.max.useOverride': false,
      });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { world: WORLD, other: OTHER, id: MODULE_ID },
  );
}

const messageCount = (page: Page) => page.evaluate(() => game.messages.size as number);
const lastMessage = (page: Page) => page.evaluate(() => game.messages.contents.at(-1).id as string);
const card = (page: Page, id: string) =>
  page.locator(`#chat .chat-log li.chat-message[data-message-id="${id}"]`);
const buttons = (page: Page, id: string) => card(page, id).locator('button.cac-reaction');

/** La défense physique du personnage décide si l'attaque le touche. */
const setDefense = (gm: Page, actor: string, defense: 'phy' | 'cog', value: number) =>
  gm.evaluate(
    async ({ actor, defense, value }) => {
      await game.actors.getName(actor).update({
        [`system.defenses.${defense}.override`]: value,
        [`system.defenses.${defense}.useOverride`]: true,
      });
    },
    { actor, defense, value },
  );

/**
 * Le MJ, sans canvas, désigne les cibles et frappe avec l'épée de l'adversaire. Les cibles sont posées sans jeton
 * dessiné : le système n'en lit que l'acteur (`rpg:src/system/utils/generic.ts`, `getTargetDescriptors`).
 */
async function attack(gm: Page, targets: string[]): Promise<string> {
  const before = await messageCount(gm);
  await gm.evaluate(
    async ({ name, targets }) => {
      const set = game.user.targets as unknown as Set<object>;
      set.clear();
      for (const target of targets) set.add({ actor: game.actors.getName(target) });
      const actor = game.actors.getName(name);
      const scene = game.scenes.active;
      const weapon = actor.items.find((item: any) => item.type === 'weapon');
      await actor.useItem(weapon.strikeAction, {
        configurable: false,
        shouldConsume: false,
        speaker: { scene: scene.id, token: scene.tokens.getName(name).id, alias: name },
      });
      set.clear();
    },
    { name: WORLD.adversary, targets },
  );
  await expect.poll(() => messageCount(gm)).toBe(before + 1);
  return lastMessage(gm);
}

/** Le joueur prend une posture depuis sa fiche (une action sans jet ni consommation). */
async function takeStance(page: Page, itemName: string): Promise<void> {
  const sheet = page.locator('.application.sheet.actor');
  // Deux canvas sur la machine : le double clic se perd parfois, on le refait.
  await expect(async () => {
    const { x, y } = await tokenPoint(page, WORLD.character);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.dblclick(x, y);
    await expect(sheet).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 45_000 });
  await sheet.locator('nav [data-tab="actions"]').click();
  const before = await messageCount(page);
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: itemName }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await expect.poll(() => messageCount(page)).toBe(before + 1);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

const focus = (page: Page, name: string) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.foc.value as number, name);

test('Iron et Vine : boutons sur la carte d’attaque, chez le joueur et le MJ', async ({
  gm,
  player,
}) => {
  test.setTimeout(360_000);
  try {
    await prepare(gm.page);
    await openChat(gm.page);
    await takeStance(player.page, 'Ironstance');
    await openChat(player.page);

    // Iron, attaque ratée sur deux cibles : le joueur ne voit que le bouton de son personnage.
    await setDefense(gm.page, WORLD.character, 'phy', 40);
    await setDefense(gm.page, OTHER, 'phy', 40);
    let id = await attack(gm.page, [WORLD.character, OTHER]);
    await expect(buttons(gm.page, id)).toHaveText([
      new RegExp(`Iron.*${WORLD.character}`),
      new RegExp(`Iron.*${OTHER}`),
    ]);
    await expect(buttons(player.page, id)).toHaveText([new RegExp(`Iron.*${WORLD.character}`)]);

    // Le clic lance Reactive Strike contre l'attaquant : consommation du système, 1 focus.
    const before = await messageCount(player.page);
    await buttons(player.page, id).click();
    await player.page.locator('.item-consume [data-action="continue"]').click();
    await expect.poll(() => messageCount(player.page)).toBe(before + 1);
    await expect.poll(() => focus(gm.page, WORLD.character)).toBe(1);
    expect(
      await gm.page.evaluate(() =>
        game.messages.contents
          .at(-1)
          .getFlag('cosmere-rpg', 'message.targets')
          .map((target: any) => target.name),
      ),
    ).toEqual([WORLD.adversary]);

    // Attaque réussie : rien pour Iron.
    await setDefense(gm.page, WORLD.character, 'phy', 0);
    id = await attack(gm.page, [WORLD.character]);
    await expect(card(player.page, id)).toBeVisible();
    await expect(buttons(player.page, id)).toHaveCount(0);

    // Changement de posture : la carte déjà affichée suit.
    await takeStance(player.page, 'Vinestance');
    await expect(buttons(player.page, id)).toHaveText([
      /Vine.*(Athletics test|test d'Athlétisme)\s*$/,
    ]);

    await setDefense(gm.page, WORLD.character, 'phy', 40);
    const missed = await attack(gm.page, [WORLD.character]);
    await expect(buttons(player.page, missed)).toHaveText([/Vine.*éraflé|Vine.*grazed/]);

    // Vine : test d'Athlétisme contre la défense cognitive, puis perte de focus appliquée par le MJ.
    await setDefense(gm.page, WORLD.adversary, 'cog', 0);
    const count = await messageCount(player.page);
    await buttons(player.page, missed).click();
    const dialog = player.page.locator('dialog.roll-configuration');
    await dialog.locator('[data-action="submit"]').click();
    await expect.poll(() => messageCount(player.page)).toBe(count + 1);
    const test = await lastMessage(player.page);
    await expect(buttons(gm.page, test)).toHaveText([new RegExp(WORLD.adversary)]);
    await buttons(gm.page, test).click();
    await expect.poll(() => focus(gm.page, WORLD.adversary)).toBeLessThan(8);
    await expect(buttons(gm.page, test)).toBeDisabled();

    // Réglage coupé : plus de bouton sur une nouvelle carte.
    await gm.page.evaluate((id) => game.settings.set(id, 'stanceReactions', false), MODULE_ID);
    id = await attack(gm.page, [WORLD.character]);
    await expect(card(player.page, id)).toBeVisible();
    await expect(buttons(player.page, id)).toHaveCount(0);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    await restore(gm.page);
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

test('avec Advanced Encounters : la réaction de Vine est décomptée, puis le bouton disparaît', async ({
  browser,
  baseURL,
  gm,
}) => {
  test.setTimeout(360_000);
  let player: Awaited<ReturnType<typeof join>> | undefined;
  try {
    await toggleEncounters(gm.page, true);
    await prepare(gm.page);
    player = await join(browser, baseURL!, WORLD.player, { canvas: true });
    await openChat(gm.page);
    await takeStance(player.page, 'Vinestance');
    await openChat(player.page);
    // Le combat, au tour du personnage : Advanced Encounters lui donne sa réaction.
    await gm.page.evaluate(async (name) => {
      const scene = game.scenes.active;
      const combat = await (globalThis as any).Combat.create({ scene: scene.id });
      const token = scene.tokens.getName(name);
      const [combatant] = await combat.createEmbeddedDocuments('Combatant', [
        { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
      ]);
      await combat.activate();
      await combat.startCombat();
      await combatant.onTurnStart();
    }, WORLD.character);
    const remaining = () =>
      gm.page.evaluate(
        (id) =>
          game.combat.combatants.contents[0].getFlag(id, 'reactionsAvailable')[0]
            .remaining as number,
        ENCOUNTERS,
      );
    await expect.poll(remaining).toBe(1);

    await setDefense(gm.page, WORLD.character, 'phy', 0);
    const id = await attack(gm.page, [WORLD.character]);
    await expect(buttons(player.page, id)).toHaveCount(1);
    await buttons(player.page, id).click();
    await player.page.locator('dialog.roll-configuration [data-action="submit"]').click();
    await expect.poll(remaining).toBe(0);
    await expect(buttons(player.page, id)).toHaveCount(0);
    await expect(buttons(gm.page, id)).toHaveCount(0);

    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
    expect(moduleErrors(player), 'erreurs du module chez le joueur').toEqual([]);
  } finally {
    if (player) await leave(player);
    await gm.page.evaluate(async () => {
      for (const combat of [...game.combats]) await combat.delete();
    });
    await restore(gm.page);
    await toggleEncounters(gm.page, false);
  }
});

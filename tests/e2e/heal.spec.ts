// Soin (J2.2), par les gestes du joueur : la fiche, le bouton d'utilisation, les dialogues du système, la sélection du
// jeton, le bouton de la carte. L'allié appartient au joueur, comme le demandent la sélection et les boutons du système.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled, withoutGm } from './foundry';
import { openChat, openSheet, target, tokenPoint } from './gestures';
import { SYSTEM, WORLD } from './world';

const ALLY = WORLD.ally;
const RANK = 2;
const TREAT = 'ces-treat-medicine';

/** Donne au soigneur la Médecine et le focus ; blesse les deux personnages, en MJ. */
async function prepare(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ names, rank }) => {
      await game.actors.getName(names.character).update({
        'system.skills.med.rank': rank,
        'system.resources.foc.value': 4,
        'system.resources.hea.value': 1,
      });
      await game.actors.getName(names.ally).update({ 'system.resources.hea.value': 1 });
    },
    { names: WORLD, rank: RANK },
  );
}

const state = (page: Page, name: string) =>
  page.evaluate((name) => {
    const { resources } = game.actors.getName(name).system;
    return { health: resources.hea.value as number, focus: resources.foc.value as number };
  }, name);

/** Le joueur ajoute à son personnage un objet d'un compendium, comme en le glissant sur sa fiche. */
async function addFromPack(player: Page, pack: string, id: string): Promise<void> {
  await player.evaluate(
    async ({ pack, id, name }) => {
      const document = await game.packs.get(pack).getDocument(id);
      await game.actors.getName(name).createEmbeddedDocuments('Item', [document.toObject()]);
    },
    { pack, id, name: WORLD.character },
  );
}

const actionNames = (player: Page) =>
  player.evaluate(
    (name) => game.actors.getName(name).actions.map((action: any) => action.name as string),
    WORLD.character,
  );

/** Utilise une action depuis la fiche : bouton d'utilisation, consommation, dialogue de jet. Rend la carte. */
async function useFromSheet(player: Page, actionName: string, modifier = 20): Promise<string> {
  const sheet = await openSheet(player);
  await sheet.locator('nav [data-tab="actions"]').click();

  const before = await player.evaluate(() => game.messages.size as number);
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: player.locator('.name', { hasText: actionName }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await player.locator('.item-consume [data-action="continue"]').click();
  const dialog = player.locator('dialog.roll-configuration');
  await expect(dialog).toBeVisible();
  // Un modificateur temporaire assure la réussite, ou l'échec, du test DD 15.
  await dialog.locator('input[name="temporaryMod"]').fill(String(modifier));
  await dialog.locator('input[name="temporaryMod"]').press('Tab');
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => player.evaluate(() => game.messages.size as number)).toBe(before + 1);
  const id = await player.evaluate(() => game.messages.contents.at(-1).id as string);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

/** Sélectionne un jeton d'un clic, puis clique le bouton de soin de la carte. */
async function healFromCard(player: Page, messageId: string, tokenName: string): Promise<void> {
  const { x, y } = await tokenPoint(player, tokenName);
  await player.mouse.move(x, y, { steps: 5 });
  await player.mouse.click(x, y);
  await expect
    .poll(() => player.evaluate(() => canvas.tokens.controlled.map((t: any) => t.name)))
    .toEqual([tokenName]);
  await openChat(player);
  await player.locator(`#chat [data-message-id="${messageId}"] button.cac-heal`).click();
}

test('Soigner (Médecine) : un allié regagne les rangs en Médecine, pour 2 focus', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  // Le système donne ses actions de base par ce pack ; l'action du module l'accompagne.
  await addFromPack(player.page, 'cosmere-rpg.actions', '9jWJDfNy3looIZYQ');
  await expect.poll(() => actionNames(player.page)).toContain('Treat (Medicine)');

  const messageId = await useFromSheet(player.page, 'Treat (Medicine)');
  await expect.poll(() => state(gm.page, WORLD.character)).toMatchObject({ focus: 2 });
  await healFromCard(player.page, messageId, ALLY);

  await expect.poll(() => state(gm.page, ALLY)).toMatchObject({ health: 1 + RANK });
  expect((await state(gm.page, WORLD.character)).health).toBe(1);
});

test('Soigner raté : le bouton est grisé avec « Échec » et soigne quand même', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  await addFromPack(player.page, `${SYSTEM}.actions`, 'cesTreatMedicine');

  const messageId = await useFromSheet(player.page, 'Treat (Medicine)', -20);
  await openChat(player.page);
  const button = player.page.locator(`#chat [data-message-id="${messageId}"] button.cac-heal`);
  await expect(button).toContainText('Failure');
  await expect(button).toBeEnabled();
  await expect(button).toHaveCSS('filter', 'grayscale(1)');
  await healFromCard(player.page, messageId, ALLY);

  await expect.poll(() => state(gm.page, ALLY)).toMatchObject({ health: 1 + RANK });
});

test('Soigner sur soi : le jeton ciblé donne le désavantage', async ({ gm, player }) => {
  await prepare(gm.page);
  await addFromPack(player.page, `${SYSTEM}.actions`, 'cesTreatMedicine');
  expect(
    await player.page.evaluate(
      ({ name, id }) =>
        game.actors.getName(name).actions.some((action: any) => action.system.id === id),
      { name: WORLD.character, id: TREAT },
    ),
  ).toBe(true);

  await target(player.page, WORLD.character);
  const messageId = await useFromSheet(player.page, 'Treat (Medicine)');
  const d20 = await player.page.evaluate(
    (id) => game.messages.get(id).rolls[0].terms[0].results.length as number,
    messageId,
  );
  expect(d20).toBe(2);
  await healFromCard(player.page, messageId, WORLD.character);

  await expect.poll(() => state(gm.page, WORLD.character)).toMatchObject({ health: 1 + RANK });
});

test('Field Medicine : un jet dé de la cible + rangs, pour 1 focus', async ({ gm, player }) => {
  await prepare(gm.page);
  await addFromPack(player.page, 'cosmere-rpg.heroic-paths', 'Aanofomkj7Z5WO9E');
  await expect.poll(() => actionNames(player.page)).toContain('Field Medicine');

  const messageId = await useFromSheet(player.page, 'Field Medicine');
  await expect.poll(() => state(gm.page, WORLD.character)).toMatchObject({ focus: 3 });
  await healFromCard(player.page, messageId, ALLY);

  // Un seul jet, « dé de la cible + rangs », lancé au clic et posté dans le journal.
  const clickRolls = () =>
    player.page.evaluate(
      (card) =>
        game.messages.contents
          .filter((m: any) => m.id !== card)
          .flatMap((m: any) =>
            m.rolls.map((roll: any) => ({
              formula: roll.formula as string,
              total: roll.total as number,
            })),
          ),
      messageId,
    );
  await expect.poll(async () => (await clickRolls()).length).toBeGreaterThan(0);
  const rolls = await clickRolls();
  const formulas = rolls.map((roll: { formula: string }) => roll.formula);
  const recovery = rolls[0]!.total;
  expect(formulas).toHaveLength(1);
  expect(formulas[0]).toMatch(new RegExp(`^1?d\\d+ \\+ ${RANK}$`));
  expect(recovery).toBeGreaterThan(RANK);
  const max = await gm.page.evaluate(
    (name) => game.actors.getName(name).system.resources.hea.max.value as number,
    ALLY,
  );
  await expect
    .poll(() => state(gm.page, ALLY))
    .toMatchObject({ health: Math.min(max, 1 + recovery) });
});

test('Resuscitation : Field Medicine sur une cible Unconscious coûte 3 focus et la soigne', async ({
  gm,
  player,
}) => {
  const unconscious = (active: boolean) =>
    gm.page.evaluate(
      async ({ name, active }) =>
        void (await game.actors.getName(name).toggleStatusEffect('unconscious', { active })),
      { name: ALLY, active },
    );
  await prepare(gm.page);
  await addFromPack(player.page, 'cosmere-rpg.heroic-paths', 'Aanofomkj7Z5WO9E');
  await addFromPack(player.page, 'cosmere-rpg.heroic-paths', '6SEpc8Q7UTNQvthy');
  await expect.poll(() => actionNames(player.page)).toContain('Field Medicine');
  await unconscious(true);

  await target(player.page, ALLY);
  const messageId = await useFromSheet(player.page, 'Field Medicine');
  // 4 focus au départ, 3 consommés au lieu de 1.
  await expect.poll(() => state(gm.page, WORLD.character)).toMatchObject({ focus: 1 });
  await openChat(player.page);
  await expect(
    player.page.locator(`#chat [data-message-id="${messageId}"] button.cac-heal`),
  ).toContainText('Revive');
  await healFromCard(player.page, messageId, ALLY);

  await expect.poll(async () => (await state(gm.page, ALLY)).health).toBeGreaterThan(1);
});

/** Le personnage meurt d'une blessure mortelle : l'état *Dead* sur l'objet, l'icône du Vaincu, le combattant marqué. */
const kill = (gm: Page) =>
  gm.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.createEmbeddedDocuments('Item', [
      {
        name: 'Blessure mortelle d’essai',
        type: 'injury',
        system: { type: 'death' },
        effects: [{ name: 'Dead', statuses: ['dead'], transfer: true }],
      },
    ]);
    await actor.toggleStatusEffect('dead', { active: true });
    await actor.update({ 'system.resources.hea.value': 0 });
    const scene = game.scenes.active;
    const combat = await (globalThis as any).Combat.create({ scene: scene.id });
    const token = scene.tokens.getName(name);
    await combat.createEmbeddedDocuments('Combatant', [
      { tokenId: token.id, sceneId: scene.id, actorId: token.actorId, defeated: true },
    ]);
    await combat.activate();
  }, ALLY);

const fate = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return {
      dead: actor.statuses.has('dead') as boolean,
      health: actor.system.resources.hea.value as number,
      injuries: actor.items.filter((item: any) => item.type === 'injury').length as number,
      defeated: game.combats.contents[0].combatants.contents[0].defeated as boolean,
    };
  }, ALLY);

for (const [outcome, modifier] of [
  ['réussie', 20],
  ['manquée', -20],
] as const) {
  test(`Resuscitation ${outcome} sur une cible Dead`, async ({ gm, player }) => {
    await prepare(gm.page);
    await addFromPack(player.page, 'cosmere-rpg.heroic-paths', 'Aanofomkj7Z5WO9E');
    await addFromPack(player.page, 'cosmere-rpg.heroic-paths', '6SEpc8Q7UTNQvthy');
    await expect.poll(() => actionNames(player.page)).toContain('Field Medicine');
    await kill(gm.page);

    await target(player.page, ALLY);
    const messageId = await useFromSheet(player.page, 'Field Medicine', modifier);
    await expect.poll(() => state(gm.page, WORLD.character)).toMatchObject({ focus: 1 });
    await openChat(player.page);
    const card = player.page.locator(`#chat [data-message-id="${messageId}"]`);
    // Le délai depuis la mort n'est pas suivi : la carte le rappelle.
    await expect(card.locator('.cac-heal-delay')).toContainText(String(RANK));
    await healFromCard(player.page, messageId, ALLY);

    if (modifier < 0) {
      await settled(player.page, gm.page);
      expect(await fate(gm.page)).toEqual({ dead: true, health: 0, injuries: 1, defeated: true });
      return;
    }
    await expect
      .poll(() => fate(gm.page))
      .toMatchObject({
        dead: false,
        injuries: 1,
        defeated: false,
      });
    expect((await fate(gm.page)).health).toBeGreaterThan(0);
  });
}

test('Resuscitation sans MJ connecté : le joueur ramène son personnage à la vie', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  await addFromPack(player.page, 'cosmere-rpg.heroic-paths', 'Aanofomkj7Z5WO9E');
  await addFromPack(player.page, 'cosmere-rpg.heroic-paths', '6SEpc8Q7UTNQvthy');
  await kill(gm.page);
  await expect.poll(async () => (await fate(player.page)).dead).toBe(true);
  await withoutGm(gm.page, player.page, async () => {
    await target(player.page, ALLY);
    const messageId = await useFromSheet(player.page, 'Field Medicine');
    await healFromCard(player.page, messageId, ALLY);
    await expect
      .poll(() => fate(player.page))
      .toMatchObject({ dead: false, injuries: 1, defeated: false });
    await expect.poll(async () => (await fate(player.page)).health).toBeGreaterThan(0);
  });
});

test('sans rang en Médecine, le socle refuse « Soigner » : ni coût ni carte', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate(async (name) => {
    await game.actors.getName(name).update({ 'system.resources.foc.value': 4 });
  }, WORLD.character);
  await addFromPack(player.page, `${SYSTEM}.actions`, 'cesTreatMedicine');
  const before = await player.page.evaluate(() => game.messages.size as number);
  await player.page.evaluate(
    async ({ name, id }) => {
      const actor = game.actors.getName(name);
      await actor.useItem(actor.items.find((item: any) => item.system.id === id));
    },
    { name: WORLD.character, id: TREAT },
  );
  await settled(player.page, gm.page);
  await expect(player.page.locator('.item-consume')).toHaveCount(0);
  expect(await player.page.evaluate(() => game.messages.size as number)).toBe(before);
  expect(await state(gm.page, WORLD.character)).toMatchObject({ focus: 4 });
});

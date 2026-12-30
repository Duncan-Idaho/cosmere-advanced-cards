// Main secondaire (#43) et mains nues (#172), par les gestes du joueur : *Strike* d'une arme ou *Unarmed Attack*
// utilisées depuis la fiche, fenêtre de consommation du système.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openSheet } from './gestures';
import { nextRound, startCombat } from './rules';
import { WORLD } from './world';

const WEAPON = 'Couteau d’essai';

/** Une arme équipée en main secondaire, et 3 points de focus. */
const prepare = (gm: Page) =>
  gm.evaluate(
    async ({ name, weapon }) => {
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [
        {
          name: weapon,
          type: 'weapon',
          system: {
            id: 'e2e-knife',
            equipped: true,
            equip: { hand: 'off_hand' },
            strike: { skill: 'lwp' },
            damage: { formula: '1d4', type: 'keen' },
            traits: {
              offhand: { defaultActive: false, active: false },
              two_handed: { defaultActive: false, active: false },
            },
          },
        },
      ]);
      await actor.update({ 'system.resources.foc.max.override': 3 });
      await actor.update({ 'system.resources.foc.value': 3 });
    },
    { name: WORLD.character, weapon: WEAPON },
  );

const changeWeapon = (gm: Page, changes: object) =>
  gm.evaluate(
    async ({ name, weapon, changes }) => {
      await game.actors.getName(name).items.getName(weapon).update(changes);
    },
    { name: WORLD.character, weapon: WEAPON, changes },
  );

const focus = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.resources.foc.value as number,
    WORLD.character,
  );

const messageCount = (page: Page) => page.evaluate(() => game.messages.size as number);

async function clickStrike(page: Page, action: string = WEAPON): Promise<Locator> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: action }),
    })
    .locator('[data-action="use-item"]')
    .click();
  return sheet;
}

async function closeSheet(sheet: Locator): Promise<void> {
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

/** Valide la fenêtre de jet, puis attend la carte. */
async function roll(page: Page, before: number): Promise<void> {
  const dialog = page.locator('dialog.roll-configuration');
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => messageCount(page)).toBe(before + 1);
}

test('Main secondaire : 2 focus, 1 avec Offhand, rien en main principale', async ({
  gm,
  player,
}) => {
  const page = player.page;
  const consume = page.locator('.item-consume');
  const note = consume.locator('.cac-cost-note');
  const amount = consume.locator('input[type="number"]');
  const proceed = consume.locator('[data-action="continue"]');
  await prepare(gm.page);

  // Sans le trait : 2 focus proposés, avec la raison, puis débités.
  let before = await messageCount(page);
  let sheet = await clickStrike(page);
  await expect(amount).toHaveValue('2');
  await expect(note).toHaveCount(1);
  await expect(note).toContainText(/off hand|secondaire/);
  await proceed.click();
  await roll(page, before);
  await expect.poll(() => focus(page)).toBe(1);
  await closeSheet(sheet);

  // Focus insuffisant : refusé par le système.
  before = await messageCount(page);
  sheet = await clickStrike(page);
  await proceed.click();
  await expect(consume).toHaveCount(0);
  await settled(page, gm.page);
  expect(await messageCount(page)).toBe(before);
  expect(await focus(page)).toBe(1);
  await closeSheet(sheet);

  // Trait Offhand actif : 1 focus, dit dans la raison ; le montant choisi par le joueur est suivi.
  await changeWeapon(gm.page, {
    'system.traits.offhand.defaultActive': true,
    'system.traits.offhand.active': true,
  });
  sheet = await clickStrike(page);
  await expect(amount).toHaveValue('1');
  await expect(note).toContainText('Offhand');
  await amount.fill('0');
  await amount.press('Tab');
  await expect(amount).toHaveValue('0');
  await expect(note).toHaveCount(1);
  await proceed.click();
  await roll(page, before);
  expect(await focus(page)).toBe(1);
  await closeSheet(sheet);

  // Décoché : rien n'est débité.
  before = await messageCount(page);
  sheet = await clickStrike(page);
  await consume.locator('input[type="checkbox"]').click();
  await expect(consume.locator('input[type="checkbox"]')).not.toBeChecked();
  await proceed.click();
  await roll(page, before);
  expect(await focus(page)).toBe(1);
  await closeSheet(sheet);

  // Main principale : pas de fenêtre de consommation.
  await changeWeapon(gm.page, { 'system.equip.hand': 'main_hand' });
  before = await messageCount(page);
  sheet = await clickStrike(page);
  await expect(page.locator('dialog.roll-configuration')).toBeVisible();
  await expect(consume).toHaveCount(0);
  await roll(page, before);
  expect(await focus(page)).toBe(1);
  await closeSheet(sheet);
});

/** *Unarmed Attack* d'un compendium, donnée au personnage ; rend son nom. */
const addUnarmed = (gm: Page, pack: string, id: string) =>
  gm.evaluate(
    async ({ name, pack, id }) => {
      const documents = await game.packs.get(pack).getDocuments();
      const source = documents.find((item: any) => item.system.id === id);
      await game.actors.getName(name).createEmbeddedDocuments('Item', [source.toObject()]);
      return source.name as string;
    },
    { name: WORLD.character, pack, id },
  );

/** Utilise une action jusqu'à sa carte et rend le montant proposé, ou `null` sans fenêtre de consommation. */
async function use(page: Page, action: string, note?: RegExp): Promise<string | null> {
  const before = await messageCount(page);
  const sheet = await clickStrike(page, action);
  const consume = page.locator('.item-consume');
  await expect(consume.or(page.locator('dialog.roll-configuration')).first()).toBeVisible();
  let amount: string | null = null;
  if (await consume.isVisible()) {
    amount = await consume.locator('input[type="number"]').inputValue();
    if (note) await expect(consume.locator('.cac-cost-note')).toContainText(note);
    await consume.locator('[data-action="continue"]').click();
  }
  await roll(page, before);
  await closeSheet(sheet);
  return amount;
}

async function unarmedTurns(gm: Page, page: Page, unarmed: string): Promise<void> {
  const warning = page.locator('#notifications .notification.warning', {
    hasText: /unarmed|mains nues|both hands|deux mains/,
  });
  await changeWeapon(gm, { 'system.equip.hand': 'main_hand' });
  await startCombat(gm, [WORLD.character, WORLD.adversary]);

  // Arme principale, puis mains nues : la main secondaire.
  expect(await use(page, WEAPON)).toBeNull();
  expect(await use(page, unarmed, /unarmed|mains nues/)).toBe('2');
  await expect.poll(() => focus(page)).toBe(1);

  // Au round suivant tout repart : mains nues sans coût, puis l'arme principale est rappelée, sans être bloquée.
  await nextRound(gm);
  await settled(gm, page);
  expect(await use(page, unarmed)).toBeNull();
  await expect(warning).toHaveCount(0);
  expect(await use(page, WEAPON)).toBeNull();
  await expect(warning).toHaveCount(1);

  // Son tour commence dans le suivi : les mains sont libres.
  await gm.evaluate(async () => {
    const { id } = game.combat.combatants.find((one: any) => one.actor.type === 'character');
    await game.combat.update({ turn: null });
    await game.combat.update({ turn: game.combat.turns.findIndex((one: any) => one.id === id) });
  });
  await settled(gm, page);
  expect(await use(page, unarmed)).toBeNull();

  // Arme à deux mains puis mains nues : rappel.
  await page.evaluate(() => ui.notifications.clear());
  await expect(warning).toHaveCount(0);
  await changeWeapon(gm, {
    'system.traits.two_handed.defaultActive': true,
    'system.traits.two_handed.active': true,
  });
  await nextRound(gm);
  await settled(gm, page);
  expect(await use(page, WEAPON)).toBeNull();
  expect(await use(page, unarmed)).toBeNull();
  await expect(warning).toHaveCount(1);
}

for (const tag of [[], ['@encounters']]) {
  test(
    `Mains nues : une main chacune, au tour (${tag[0] ?? 'sans Advanced Encounters'})`,
    { tag },
    async ({ gm, player }) => {
      await prepare(gm.page);
      const unarmed = await addUnarmed(gm.page, 'cosmere-rpg.actions', 'unarmed-attack');
      await unarmedTurns(gm.page, player.page, unarmed);
    },
  );
}

test(
  'Mains nues du Handbook après l’arme principale : coût, réduit avec l’expertise',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    await prepare(gm.page);
    const pack = await gm.page.evaluate(async () => {
      for (const pack of game.packs) {
        if (pack.metadata.packageName !== 'cosmere-rpg-stormlight-handbook') continue;
        if (pack.documentName !== 'Item') continue;
        const documents = await pack.getDocuments();
        if (documents.some((item: any) => item.system.id === 'unarmed')) return pack.collection;
      }
      return null;
    });
    const unarmed = await addUnarmed(gm.page, pack!, 'unarmed');
    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      const expertises = [...actor.system.expertises, { type: 'weapon', id: 'unarmed' }];
      await actor.update({ 'system.expertises': expertises });
    }, WORLD.character);
    await changeWeapon(gm.page, { 'system.equip.hand': 'main_hand' });
    await startCombat(gm.page, [WORLD.character, WORLD.adversary]);

    await use(player.page, WEAPON);
    expect(await use(player.page, unarmed, /expertise/)).toBe('1');
  },
);

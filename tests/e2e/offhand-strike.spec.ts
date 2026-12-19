// Main secondaire (#43), par les gestes du joueur : *Strike* d'une arme utilisée depuis la fiche, fenêtre de
// consommation du système.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors } from './foundry';
import { tokenPoint } from './gestures';
import { MODULE_ID, WORLD } from './world';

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
            traits: { offhand: { defaultActive: false, active: false } },
          },
        },
      ]);
      await actor.update({ 'system.resources.foc.max.override': 3 });
      await actor.update({ 'system.resources.foc.value': 3 });
    },
    { name: WORLD.character, weapon: WEAPON },
  );

const restore = (gm: Page) =>
  gm.evaluate(
    async ({ id, name }) => {
      await game.settings.set(id, 'offhandStrike', true);
      const actor = game.actors.getName(name);
      await actor.deleteEmbeddedDocuments(
        'Item',
        actor.items.map((item: any) => item.id),
      );
      await actor.update({
        'system.resources.foc.max.override': null,
        'system.resources.foc.value': 0,
      });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { id: MODULE_ID, name: WORLD.character },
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

async function clickStrike(page: Page): Promise<Locator> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: WEAPON }),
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
  try {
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
    await page.waitForTimeout(1000);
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

    for (const session of [gm, player]) {
      expect(moduleErrors(session), 'erreurs du module').toEqual([]);
    }
  } finally {
    await restore(gm.page);
  }
});

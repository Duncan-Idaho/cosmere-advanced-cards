// *Cheap Shot* (#120) et *Subtle Takedown* (#125), par les gestes du joueur : action utilisée depuis la fiche, fenêtre de jet du système.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openSheet } from './gestures';
import { WORLD } from './world';

/** Utilise l'action depuis la fiche et rend la fenêtre de jet ouverte, avec la fiche. */
async function openRollWindow(page: Page, action: string) {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: action }),
    })
    .locator('[data-action="use-item"]')
    .click();
  const consume = page.locator('.item-consume [data-action="continue"]');
  const dialog = page.locator('dialog.roll-configuration');
  await expect(consume.or(dialog).first()).toBeVisible();
  if (await consume.isVisible()) await consume.click();
  await expect(dialog).toBeVisible();
  return { sheet, dialog, box: dialog.locator('input[name="raiseStakes"]') };
}

/** Jette, puis dit si la carte produite porte un dé d'intrigue. */
async function rollAndReadPlotDie(page: Page, window: Awaited<ReturnType<typeof openRollWindow>>) {
  const before = await page.evaluate(() => game.messages.size as number);
  await window.dialog.locator('[data-action="submit"]').click();
  await expect(window.dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  await window.sheet.locator('[data-action="close"]').click();
  await expect(window.sheet).toHaveCount(0);
  return page.evaluate(() =>
    game.messages.contents.at(-1).rolls[0].dice.some((die: any) => die.isPlotDie),
  );
}

test(
  'Cheap Shot du Handbook : case cochée, dé d’intrigue sur la carte, décochable',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    await gm.page.evaluate(async (name) => {
      const pack = 'cosmere-rpg-stormlight-handbook.heroic-paths';
      const talent = await game.packs.get(pack).getDocument('RJe0IHplvdkRGgM5');
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', [talent.toObject()]);
      await actor.update({ 'system.resources.foc.max.override': 3 });
      await actor.update({ 'system.resources.foc.value': 3 });
    }, WORLD.character);

    const checked = await openRollWindow(player.page, 'Cheap Shot');
    await expect(checked.box).toBeChecked();
    expect(await rollAndReadPlotDie(player.page, checked)).toBe(true);

    const unchecked = await openRollWindow(player.page, 'Cheap Shot');
    await unchecked.box.uncheck();
    // La fenêtre se redessine au changement : la case doit rester décochée.
    await expect(unchecked.dialog.locator('.roll-config.plot')).toHaveCount(0);
    await expect(unchecked.box).not.toBeChecked();
    expect(await rollAndReadPlotDie(player.page, unchecked)).toBe(false);
  },
);

test(
  'Subtle Takedown du Handbook : case cochée, dé d’intrigue sur la carte',
  { tag: '@handbook' },
  async ({ gm, player }) => {
    await gm.page.evaluate(async (name) => {
      const pack = 'cosmere-rpg-stormlight-handbook.heroic-paths';
      const talent = await game.packs.get(pack).getDocument('K7xoqesNtEPWEUKk');
      await game.actors.getName(name).createEmbeddedDocuments('Item', [talent.toObject()]);
    }, WORLD.character);

    const window = await openRollWindow(player.page, 'Subtle Takedown');
    await expect(window.box).toBeChecked();
    expect(await rollAndReadPlotDie(player.page, window)).toBe(true);
  },
);

test('Test sans dégâts : case cochée pour cheap-shot seulement', async ({ gm, player }) => {
  await gm.page.evaluate(async (name) => {
    const action = (label: string, id: string) => ({
      name: label,
      type: 'action',
      system: {
        id,
        activation: { type: 'skill_test', cost: { type: 'act', value: 1 } },
        skillTest: { skill: 'thv', attribute: 'spd' },
      },
    });
    await game.actors
      .getName(name)
      .createEmbeddedDocuments('Item', [
        action('Coup bas d’essai', 'cheap-shot'),
        action('Autre coup d’essai', 'cac-test-other'),
      ]);
  }, WORLD.character);

  const other = await openRollWindow(player.page, 'Autre coup d’essai');
  await expect(other.box).not.toBeChecked();
  expect(await rollAndReadPlotDie(player.page, other)).toBe(false);

  const cheap = await openRollWindow(player.page, 'Coup bas d’essai');
  await expect(cheap.box).toBeChecked();
  expect(await rollAndReadPlotDie(player.page, cheap)).toBe(true);
});

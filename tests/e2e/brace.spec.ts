// Brace (#99), par les gestes du joueur : l'action utilisée depuis la fiche pose l'état Braced et un rappel de
// couvert ; déplacer le jeton à la souris y met fin. Avec Prone, le rappel dit « sans couvert ».
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openSheet } from './gestures';
import { WORLD } from './world';

const braced = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).statuses.has('braced') as boolean,
    WORLD.character,
  );

async function braceFromSheet(page: Page): Promise<string> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  const before = await page.evaluate(() => game.messages.size as number);
  await sheet
    .locator('app-actor-actions-list-entry li.item', {
      has: page.locator('.name', { hasText: 'Brace' }),
    })
    .locator('[data-action="use-item"]')
    .click();
  const consume = page.locator('.item-consume [data-action="continue"]');
  if (await consume.isVisible({ timeout: 3000 }).catch(() => false)) await consume.click();
  await expect
    .poll(() => page.evaluate(() => game.messages.size as number))
    .toBeGreaterThan(before);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return page.evaluate(() =>
    game.messages.contents.map((m: any) => m.content as string).join('\n'),
  );
}

test('Brace : état Braced, rappel de couvert, fin au déplacement ; Prone sans couvert', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate(async (name) => {
    const pack = game.packs.get('cosmere-rpg.actions');
    const entry = (await pack.getIndex()).find((item: any) => item.name === 'Brace');
    const action = (await pack.getDocument(entry._id)).toObject();
    await game.actors.getName(name).createEmbeddedDocuments('Item', [action]);
  }, WORLD.character);

  const content = await braceFromSheet(player.page);
  await expect.poll(() => braced(player.page)).toBe(true);
  expect(content).toContain('cover within 5 feet');

  // Le déplacement du jeton, par le client du joueur : un glissé à la souris n'est pas fiable sur ce banc.
  await player.page.evaluate(async (name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    await token.document.update({ x: token.document.x + canvas.grid.size });
  }, WORLD.character);
  await expect.poll(() => braced(player.page)).toBe(false);

  await gm.page.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('prone', { active: true }),
    WORLD.character,
  );
  await expect
    .poll(() =>
      player.page.evaluate(
        (name) => game.actors.getName(name).statuses.has('prone') as boolean,
        WORLD.character,
      ),
    )
    .toBe(true);
  expect(await braceFromSheet(player.page)).toContain('(Prone)');
});

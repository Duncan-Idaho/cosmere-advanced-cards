// Gestes partagés par les essais des infusions : l'usage depuis la fiche, la carte, ses fenêtres et ce qui est posé.
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';
import { chatCard, openChat, openSheet } from './gestures';
import { SYSTEM, WORLD } from './world';

export const invested = (page: Page, name = WORLD.character) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.inv.value as number, name);

/** Ce que ce personnage a infusé : le porteur, puis les points. */
export const made = (page: Page, name = WORLD.character) =>
  page.evaluate(
    ({ id, name }) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ carrier, points }: any) => [carrier.name, points]),
    { id: SYSTEM, name },
  );

/** Utilise l'action depuis la fiche, avec ce montant d'investiture. Rend la carte de l'action. */
export async function use(
  page: Page,
  item: string,
  amount: number,
  { actor = WORLD.character, tested = false } = {},
): Promise<string> {
  const sheet = await openSheet(page, actor);
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.getByText(item, { exact: true }),
    })
    .locator('[data-action="use-item"]')
    .click();
  const consume = page.locator('.item-consume');
  await consume.locator('input[type="number"]').fill(String(amount));
  await consume.locator('input[type="number"]').blur();
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
  if (tested) {
    const roll = page.locator('dialog.roll-configuration');
    await roll.locator('[data-action="submit"]').click();
    await expect(roll).toHaveCount(0);
  }
  const usage = () =>
    page.evaluate(
      ({ actor, item }) => {
        const { uuid } = game.actors.getName(actor).items.getName(item);
        return game.messages.contents.findLast(
          (message: any) => message.getFlag('cosmere-rpg', 'message.item') === uuid,
        )?.id as string | undefined;
      },
      { actor, item },
    );
  await expect.poll(usage).toBeTruthy();
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  await openChat(page);
  return (await usage())!;
}

export const zone = (page: Page, id: string) => chatCard(page, id).locator('.cac-infusion');
/** Un geste de la carte : `infuse`, `refuse`, `confirm`, `choose`, `move`, `undo`. */
export const button = (where: Locator, name: string) => where.locator(`.cac-infusion-${name}`);
/** La carte chuchotée qui demande l'accord. */
export const confirmCard = (page: Page) =>
  page.locator('#chat .chat-log li.chat-message .cac-infusion-card').last();
export const window = (page: Page) => page.locator('.cac-infuse-window');

export const places = (page: Page) =>
  window(page).locator('[name="place"] option').allTextContents();

export async function validate(page: Page): Promise<void> {
  await window(page).locator('button[data-action="ok"]').click();
  await expect(window(page)).toHaveCount(0);
}

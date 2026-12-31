// *Use a Skill* et *Gain Advantage* (#189), par les gestes : la liste s'ouvre à l'usage, le MJ accorde l'avantage sur la
// carte du test, et le prochain test du joueur contre la cible, avec une autre compétence, le reçoit et le dépense.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chatCard, openChat, openSheet, target } from './gestures';
import { MODULE_ID, WORLD } from './world';

const giveActions = (gm: Page) =>
  gm.evaluate(async (name) => {
    const pack = game.packs.get('cosmere-rpg.actions');
    const index = await pack.getIndex();
    const items = [];
    for (const id of ['Use A Skill', 'Gain Advantage']) {
      const entry = index.find((item: any) => item.name === id);
      items.push((await pack.getDocument(entry._id)).toObject());
    }
    await game.actors.getName(name).createEmbeddedDocuments('Item', items);
  }, WORLD.character);

const messageCount = (page: Page) => page.evaluate(() => game.messages.size as number);
const messageAt = (page: Page, index: number) =>
  page.evaluate((index) => game.messages.contents[index].id as string, index);
const held = (page: Page) =>
  page.evaluate(
    ({ name, id }) =>
      (game.actors.getName(name).getFlag(id, 'gainedAdvantages') ?? []).length as number,
    { name: WORLD.character, id: MODULE_ID },
  );

const list = (page: Page) => page.locator('.cac-skill-choice');
const rollWindow = (page: Page) => page.locator('dialog.roll-configuration');
const shot = async (page: Page, name: string) => {
  if (process.env.CAC_SHOT) await page.screenshot({ path: `${process.env.CAC_SHOT}-${name}.png` });
};

/** Utilise l'action depuis la fiche, puis ferme la fiche. Rend la carte de l'action. */
async function use(page: Page, name: string): Promise<string> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  const before = await messageCount(page);
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: name }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await expect.poll(() => messageCount(page)).toBe(before + 1);
  await expect(list(page)).toBeVisible();
  return messageAt(page, before);
}

async function closeSheet(page: Page): Promise<void> {
  const sheet = page.locator('.application.sheet.actor');
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

/** Choisit dans la liste, valide la fenêtre de jet. Rend la carte du test. */
async function choose(page: Page, skill: string): Promise<string> {
  const before = await messageCount(page);
  await list(page).locator(`button[data-action="${skill}"]`).click();
  await expect(list(page)).toHaveCount(0);
  await expect(rollWindow(page)).toBeVisible();
  await rollWindow(page).locator('[data-action="submit"]').click();
  await expect(rollWindow(page)).toHaveCount(0);
  await expect.poll(() => messageCount(page)).toBe(before + 1);
  return messageAt(page, before);
}

test('Use a Skill : la liste s’ouvre, et le bouton la rouvre si on la ferme', async ({
  gm,
  player,
}) => {
  await giveActions(gm.page);
  const id = await use(player.page, 'Use A Skill');
  await shot(player.page, 'liste');
  await list(player.page).locator('[data-action="close"]').click();
  await expect(list(player.page)).toHaveCount(0);
  await expect(list(gm.page)).toHaveCount(0);
  await closeSheet(player.page);

  await openChat(player.page);
  const button = chatCard(player.page, id).locator('button.cac-choose-skill');
  await expect(button).toBeEnabled();
  await button.click();
  await choose(player.page, 'prc');
  await expect(button).toBeDisabled();
  await openChat(gm.page);
  await expect(chatCard(gm.page, id).locator('button.cac-choose-skill')).toBeDisabled();
});

test('Gain Advantage : accordé par le MJ, posé puis dépensé au test suivant', async ({
  gm,
  player,
}) => {
  await giveActions(gm.page);
  await target(player.page, WORLD.adversary);
  await use(player.page, 'Gain Advantage');
  const gained = await choose(player.page, 'ded');
  await closeSheet(player.page);
  await openChat(player.page);
  await openChat(gm.page);

  const button = chatCard(gm.page, gained).locator('button.cac-gain-advantage');
  await expect(button).toContainText(WORLD.adversary);
  await expect(chatCard(player.page, gained).locator('button.cac-gain-advantage')).toHaveCount(0);
  await shot(gm.page, 'mj');
  await button.click();
  await expect.poll(() => held(player.page)).toBe(1);
  await expect(chatCard(player.page, gained).locator('.cac-skill-action')).toContainText(
    WORLD.adversary,
  );

  // La même compétence ne s'en sert pas et ne le dépense pas.
  await use(player.page, 'Use A Skill');
  const same = await choose(player.page, 'ded');
  await expect(chatCard(player.page, same).locator('.cac-roll-source')).toHaveCount(0);
  await closeSheet(player.page);
  expect(await held(player.page)).toBe(1);

  await use(player.page, 'Use A Skill');
  await list(player.page).locator('button[data-action="prc"]').click();
  await expect(rollWindow(player.page).locator('.cac-roll-note')).toContainText(WORLD.adversary);
  await shot(player.page, 'jet');
  const before = await messageCount(player.page);
  await rollWindow(player.page).locator('[data-action="submit"]').click();
  await expect.poll(() => messageCount(player.page)).toBe(before + 1);
  const other = await messageAt(player.page, before);
  await closeSheet(player.page);

  await expect(chatCard(player.page, other).locator('.cac-roll-source')).toHaveCount(1);
  const dice = await player.page.evaluate(
    (id) => game.messages.get(id).rolls[0].dice[0].number as number,
    other,
  );
  expect(dice).toBe(2);
  await expect.poll(() => held(gm.page)).toBe(0);
  await expect(button).toBeDisabled();
});

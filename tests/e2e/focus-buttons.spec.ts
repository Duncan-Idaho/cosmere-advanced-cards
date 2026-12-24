// Boutons de focus (J2.1), par le geste du joueur : jet dans le chat ou depuis la fiche, jeton sélectionné par un clic,
// bouton de la carte cliqué ; le MJ constate le focus. Le hasard est fixé pour savoir ce que le jet produit.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload } from './foundry';
import { openChat, rollSkillFromSheet, target, tokenPoint, useFromSheet } from './gestures';
import { MODULE_ID, WORLD } from './world';

/** Fixe les dés du joueur : près de 0, la face haute ; près de 1, la face basse. */
const fixDice = (page: Page, uniform: number) =>
  page.evaluate((value) => {
    const dice = (window as any).CONFIG.Dice;
    (window as any).cacRandom ??= dice.randomUniform;
    dice.randomUniform = () => value;
  }, uniform);

const focus = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.resources.foc.value as number,
    WORLD.character,
  );

const setFocus = (page: Page, value: number) =>
  page.evaluate(
    ({ name, value }) => game.actors.getName(name).update({ 'system.resources.foc.value': value }),
    { name: WORLD.character, value },
  );

/** Écrit une commande dans la saisie du journal et rend l'identifiant de la carte arrivée. */
async function say(page: Page, command: string): Promise<string> {
  await openChat(page);
  const before = await page.evaluate(() => game.messages.size as number);
  const input = page.locator('#chat-message');
  // La saisie est un `<textarea>` en V13, un `<prose-mirror>` en V14 : on y tape au clavier.
  await input.click();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  return page.evaluate(() => game.messages.contents.at(-1).id as string);
}

/** Les boutons de focus d'une carte, dans le journal ouvert par son onglet. */
async function focusButtons(page: Page, messageId: string): Promise<Locator> {
  await openChat(page);
  const bar = page.locator(`#chat [data-message-id="${messageId}"] .cac-focus-buttons`);
  await expect(bar).toBeVisible();
  return bar;
}

const amounts = (bar: Locator) =>
  bar.locator('button').evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.cacFocus));

async function selectOwnToken(page: Page): Promise<void> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.click(x, y);
  await expect
    .poll(() => page.evaluate(() => canvas.tokens.controlled.map((t: any) => t.name as string)))
    .toEqual([WORLD.character]);
}

test('dé d’intrigue seul : opportunité +1, complication −1', async ({ gm, player }) => {
  await setFocus(gm.page, 2);
  await expect.poll(() => focus(player.page)).toBe(2);

  await fixDice(player.page, 0.01);
  const opportunity = await focusButtons(player.page, await say(player.page, '/r 1dp'));
  expect(await amounts(opportunity)).toEqual(['1']);
  // Rien ne s'applique tout seul.
  expect(await focus(gm.page)).toBe(2);
  await selectOwnToken(player.page);
  await opportunity.locator('[data-cac-focus="1"]').click();
  await expect.poll(() => focus(gm.page)).toBe(3);

  await fixDice(player.page, 0.99);
  const complication = await focusButtons(player.page, await say(player.page, '/r 1dp'));
  expect(await amounts(complication)).toEqual(['-1']);
  await complication.locator('[data-cac-focus="-1"]').click();
  await expect.poll(() => focus(gm.page)).toBe(2);
});

test('carte avec cibles : −2, puis −1 modifié avec la touche du système', async ({
  gm,
  player,
}) => {
  await setFocus(gm.page, 4);
  await expect.poll(() => focus(player.page)).toBe(4);
  await fixDice(player.page, 0.5);
  await target(player.page, WORLD.adversary);
  const messageId = await rollSkillFromSheet(player.page);

  const bar = await focusButtons(player.page, messageId);
  expect(await amounts(bar)).toEqual(['-1', '-2', '-4']);
  // Sous le total, dans la section du test.
  await expect(bar.locator('xpath=..')).toHaveClass(/chat-card-section skill/);
  expect(await amounts(await focusButtons(gm.page, messageId))).toEqual(['-1', '-2', '-4']);

  await selectOwnToken(player.page);
  await bar.locator('[data-cac-focus="-2"]').click();
  await expect.poll(() => focus(gm.page)).toBe(2);

  await player.page.keyboard.down('Alt');
  await bar.locator('[data-cac-focus="-1"]').click();
  await player.page.keyboard.up('Alt');
  const input = player.page.locator('dialog input[name="modifier"]');
  await input.fill('1');
  await input.press('Enter');
  await expect.poll(() => focus(gm.page)).toBe(0);
});

test('carte d’attaque : dans la section des dégâts ; sans l’option, seul le −1 du système', async ({
  gm,
  player,
}) => {
  await setFocus(gm.page, 4);
  await gm.page.evaluate(async (name) => {
    const pack = game.packs.get('cosmere-rpg.actions');
    const attack = await pack.getDocument('DqVTxZTw827gfNJz');
    await game.actors.getName(name).createEmbeddedDocuments('Item', [attack.toObject()]);
  }, WORLD.character);
  await fixDice(player.page, 0.5);
  await target(player.page, WORLD.adversary);

  const messageId = await useFromSheet(player.page, 'Unarmed Attack');
  const bar = await focusButtons(player.page, messageId);
  expect(await amounts(bar)).toEqual(['-2', '-4']);
  await expect(bar.locator('xpath=..')).toHaveClass(/chat-card-section damage/);
  await expect(bar.locator('xpath=preceding-sibling::*[1]')).toHaveClass(/apply-buttons/);
  await selectOwnToken(player.page);
  await bar.locator('[data-cac-focus="-4"]').click();
  await expect.poll(() => focus(gm.page)).toBe(0);

  // L'option est au MJ ; elle vaut pour les cartes affichées ensuite.
  await gm.page.evaluate((id) => game.settings.set(id, 'focusResistance', false), MODULE_ID);
  await reload(player.page);
  await openChat(player.page);
  const card = player.page.locator(`#chat [data-message-id="${messageId}"]`);
  await expect(card.locator('[data-action="reduce-focus"]')).toBeVisible();
  await expect(card.locator('.cac-focus-buttons')).toHaveCount(0);
});

// Gestes du joueur partagés par les bancs : cibler un jeton, jeter une compétence depuis la fiche.
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';
import { WORLD } from './world';

/** Le point de l'écran où se trouve le centre d'un jeton, une fois la vue immobile. */
export const tokenPoint = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    // Foundry recentre la vue du joueur sur son jeton, en l'animant.
    const { CanvasAnimation } = foundry.canvas.animation;
    await CanvasAnimation.getAnimation('canvas.animatePan')?.promise;
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
    return { x: x as number, y: y as number };
  }, name);

/**
 * Ouvre la fiche par un double clic sur le jeton. Sur un poste chargé, les deux clics sont trop espacés pour que Foundry
 * y voie un double clic : on le refait.
 */
export async function openSheet(page: Page, name: string = WORLD.character): Promise<Locator> {
  const sheet = page.locator('.application.sheet.actor');
  await expect(async () => {
    if (!(await sheet.isVisible())) {
      const { x, y } = await tokenPoint(page, name);
      // Foundry ne voit le jeton survolé qu'après un mouvement de la souris.
      await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.dblclick(x, y);
    }
    await expect(sheet).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  return sheet;
}

export const targetNames = (page: Page) =>
  page.evaluate(() => [...game.user.targets].map((token: any) => token.name as string));

/** Cible un jeton comme au clavier : souris dessus, touche T. */
export async function target(page: Page, name: string): Promise<void> {
  await expect(async () => {
    const { x, y } = await tokenPoint(page, name);
    // De hors du jeton : Foundry ne voit que l'entrée du pointeur.
    await page.mouse.move(x, y - 150);
    await page.mouse.move(x, y, { steps: 5 });
    await page.waitForFunction((name) => canvas.tokens.hover?.name === name, name, {
      timeout: 2_000,
    });
  }).toPass({ timeout: 30_000 });
  await page.keyboard.press('t');
  await expect.poll(() => targetNames(page)).toEqual([name]);
}

/** Ouvre la fiche par un double clic sur le jeton, clique la première compétence, valide le dialogue. */
export async function rollSkillFromSheet(
  page: Page,
  { raiseStakes = false }: { raiseStakes?: boolean } = {},
): Promise<string> {
  const sheet = await openSheet(page);

  const before = await page.evaluate(() => game.messages.size as number);
  await sheet.locator('[data-action="roll-skill"]:visible').first().click();
  const dialog = page.locator('dialog.roll-configuration');
  await expect(dialog).toBeVisible();
  if (raiseStakes) await dialog.locator('input[name="raiseStakes"]').check();
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  const id = await page.evaluate(() => game.messages.contents.at(-1).id as string);
  // La fiche couvre le journal chez qui l'a ouverte.
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

/** Ouvre un onglet de la barre latérale : un clic sur l'onglet déjà actif la replierait. */
export async function openSidebarTab(page: Page, tab: string): Promise<void> {
  const open = await page.evaluate((tab) => {
    const { sidebar } = (window as any).ui;
    return sidebar.expanded && sidebar.tabGroups.primary === tab;
  }, tab);
  if (!open) await page.locator(`#sidebar-tabs [data-tab="${tab}"]`).click();
}

export const openChat = (page: Page): Promise<void> => openSidebarTab(page, 'chat');

/** Utilise une action depuis la fiche : bouton d'utilisation, consommation, dialogue de jet. Rend la carte. */
export async function useFromSheet(
  page: Page,
  actionName: string,
  {
    temporaryMod,
    actorName = WORLD.character,
    extraMessages = 0,
  }: { temporaryMod?: number; actorName?: string; extraMessages?: number } = {},
): Promise<string> {
  const sheet = await openSheet(page, actorName);
  await sheet.locator('nav [data-tab="actions"]').click();

  const before = await page.evaluate(() => game.messages.size as number);
  await sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: actionName }),
    })
    .locator('[data-action="use-item"]')
    .click();
  // La fenêtre de consommation n'apparaît que pour une action qui a un coût à confirmer.
  const consume = page.locator('.item-consume [data-action="continue"]');
  const dialog = page.locator('dialog.roll-configuration');
  await expect(consume.or(dialog).first()).toBeVisible();
  if (await consume.isVisible()) await consume.click();
  await expect(dialog).toBeVisible();
  if (temporaryMod !== undefined) {
    await dialog.locator('input[name="temporaryMod"]').fill(String(temporaryMod));
    await dialog.locator('input[name="temporaryMod"]').press('Tab');
  }
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);

  await expect
    .poll(() => page.evaluate(() => game.messages.size as number))
    .toBe(before + 1 + extraMessages);
  const id = await page.evaluate((index) => game.messages.contents[index].id as string, before);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

/**
 * La carte d'un message dans le journal. Foundry 14 peut l'y afficher deux fois : son journal recharge des messages
 * déjà là quand le repère qu'il garde pointe sur un message supprimé. La première est celle qu'il redessine (#144).
 */
export const chatCard = (page: Page, messageId: string): Locator =>
  page.locator(`#chat .chat-log li.chat-message[data-message-id="${messageId}"]`).first();

/** Le MJ sélectionne le jeton touché, puis clique sur le cœur de la carte d'attaque. */
export async function applyDamage(
  gm: Page,
  message: string,
  { graze, target = WORLD.adversary }: { graze: boolean; target?: string },
): Promise<void> {
  const { x, y } = await tokenPoint(gm, target);
  await gm.mouse.click(x, y);
  await expect
    .poll(() => gm.evaluate(() => canvas.tokens.controlled.map((token: any) => token.name)))
    .toEqual([target]);
  await openChat(gm);
  const section = chatCard(gm, message).locator('.chat-card-section.damage');
  if (graze) await section.locator('.dice-subtotal.right').click();
  await section.locator('.dice-roll-damage').hover();
  const messages = await gm.evaluate(() => game.messages.size as number);
  await section.locator('[data-action="apply-damage"][data-multiplier="1"]').click();
  // La fenêtre du modificateur, sauf réglage qui la saute.
  const dialog = gm.locator('.application.dialog, dialog.application').last();
  const applied = () => gm.evaluate(() => game.messages.size as number);
  await expect
    .poll(async () => (await dialog.isVisible()) || (await applied()) > messages)
    .toBe(true);
  if (await dialog.isVisible()) await dialog.locator('button[type="submit"]').click();
}

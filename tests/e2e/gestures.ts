// Gestes du joueur partagés par les bancs : cibler un jeton, jeter une compétence depuis la fiche.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';
import { WORLD } from './world';

/** Le point de l'écran où se trouve le centre d'un jeton. */
export const tokenPoint = (page: Page, name: string) =>
  page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
    return { x: x as number, y: y as number };
  }, name);

export const targetNames = (page: Page) =>
  page.evaluate(() => [...game.user.targets].map((token: any) => token.name as string));

/** Cible un jeton comme au clavier : souris dessus, touche T. */
export async function target(page: Page, name: string): Promise<void> {
  const { x, y } = await tokenPoint(page, name);
  await page.mouse.move(x, y, { steps: 5 });
  await page.keyboard.press('t');
  await expect.poll(() => targetNames(page)).toEqual([name]);
}

/** Ouvre la fiche par un double clic sur le jeton, clique la première compétence, valide le dialogue. */
export async function rollSkillFromSheet(page: Page): Promise<string> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();

  const before = await page.evaluate(() => game.messages.size as number);
  await sheet.locator('[data-action="roll-skill"]:visible').first().click();
  const dialog = page.locator('dialog.roll-configuration');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-action="submit"]').click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  const id = await page.evaluate(() => game.messages.contents.at(-1).id as string);
  // La fiche couvre le journal chez qui l'a ouverte.
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  return id;
}

/** Ouvre le journal par son onglet : un clic sur l'onglet déjà actif replierait la barre latérale. */
export async function openChat(page: Page): Promise<void> {
  const open = await page.evaluate(() => {
    const { sidebar } = (window as any).ui;
    return sidebar.expanded && sidebar.tabGroups.primary === 'chat';
  });
  if (!open) await page.locator('#sidebar-tabs [data-tab="chat"]').click();
}

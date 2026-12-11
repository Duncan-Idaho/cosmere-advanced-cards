// Gestes communs des essais : les jetons à la souris et au clavier.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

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

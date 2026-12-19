// Gestes du joueur partagés par les bancs : cibler un jeton, jeter une compétence depuis la fiche.
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';
import { waitForReady } from './foundry';
import { WORLD } from './world';

/** Le point de l'écran où se trouve le centre d'un jeton. */
export const tokenPoint = (page: Page, name: string) =>
  page.evaluate((name) => {
    const token = canvas.tokens.placeables.find((t: any) => t.name === name);
    const { x, y } = canvas.clientCoordinatesFromCanvas(token.center);
    return { x: x as number, y: y as number };
  }, name);

/**
 * Ouvre la fiche par un double clic sur le jeton. Sur un poste chargé, les deux clics sont trop espacés pour que Foundry
 * y voie un double clic : on le refait.
 */
export async function openSheet(page: Page, name: string = WORLD.character): Promise<Locator> {
  const { x, y } = await tokenPoint(page, name);
  const sheet = page.locator('.application.sheet.actor');
  // Foundry ne voit le jeton survolé qu'après un mouvement de la souris.
  await page.mouse.move(x, y, { steps: 5 });
  await expect(async () => {
    if (!(await sheet.isVisible())) await page.mouse.dblclick(x, y);
    await expect(sheet).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  return sheet;
}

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
export async function rollSkillFromSheet(
  page: Page,
  { raiseStakes = false }: { raiseStakes?: boolean } = {},
): Promise<string> {
  const { x, y } = await tokenPoint(page, WORLD.character);
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();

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
  const { x, y } = await tokenPoint(page, actorName);
  // Foundry ne voit le jeton survolé qu'après un mouvement de la souris.
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.dblclick(x, y);
  const sheet = page.locator('.application.sheet.actor');
  await expect(sheet).toBeVisible();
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

export const ENCOUNTERS = 'cosmere-advanced-encounters';

/** Active ou coupe Advanced Encounters et ce qu'il demande, puis recharge la page du MJ. */
export async function toggleEncounters(gm: Page, active: boolean): Promise<void> {
  await gm.evaluate(
    async ({ ids, active }) => {
      const configuration = { ...game.settings.get('core', 'moduleConfiguration') };
      for (const id of ids) if (game.modules.get(id)) configuration[id] = active;
      await game.settings.set('core', 'moduleConfiguration', configuration);
    },
    { ids: ['socketlib', 'lib-wrapper', ENCOUNTERS], active },
  );
  await gm.reload();
  await waitForReady(gm);
}

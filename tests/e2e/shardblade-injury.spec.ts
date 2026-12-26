// Jet de blessure de Shardblade (#86), par les gestes du MJ : le second bouton de la carte à 0 santé et celui de la
// fiche, puis la flèche « Apply Injury » de la carte produite. Avec le Stormlight Handbook, que l'instance contient.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openChat, openSidebarTab, chatCard } from './gestures';
import { WORLD } from './world';

const forceDice = (page: Page, u: number) =>
  page.evaluate((u) => {
    CONFIG.Dice.randomUniform = () => u;
  }, u);

const injuryMessages = (page: Page) =>
  page.evaluate(() =>
    (game.messages.contents as any[])
      .filter((m) => m.flags['cosmere-rpg']?.message?.type === 'injury')
      .map((m) => ({
        id: m.id as string,
        type: m.flags['cosmere-rpg'].injury.details.flags['cosmere-rpg']['injury-data']
          .type as string,
        total: m.flags['cosmere-rpg'].injury.roll.total as number,
        formula: m.flags['cosmere-rpg'].injury.roll.formula as string,
        duration: m.rolls.map((roll: any) => roll.formula as string),
      })),
  );

const items = (page: Page) =>
  page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .items.filter((item: any) => item.type === 'injury')
        .map((item: any) => [item.system.type, item.system.duration.remaining]),
    WORLD.character,
  );

test(
  'le MJ : jet de Shardblade depuis la carte à 0 santé, puis depuis la fiche',
  { tag: '@handbook' },
  async ({ gm }) => {
    const { page } = gm;
    await openChat(page);

    // La carte à 0 santé propose les deux jets, le Shardblade à côté du classique. Le monde garde le personnage à 0.
    await page.evaluate(async (name) => {
      await game.actors.getName(name).update({ 'system.resources.hea.value': 5 });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
      await game.actors.getName(name).update({ 'system.resources.hea.value': 0 });
    }, WORLD.character);
    const card = page
      .locator(`#chat .chat-log .cac-zero-health:has(.cac-injury-shardblade)`)
      .first();
    await expect(card).toBeVisible();
    await expect(card.locator('.cac-injury-shardblade')).toBeEnabled();
    expect(
      await card
        .locator('.cac-injury-shardblade')
        .evaluate((el) => el.previousElementSibling?.className),
    ).toBe('cac-injury');

    await page.screenshot({ path: 'test-results/shardblade-carte.png' });

    // 20 au d20 : une plaie, sans la déflexion ni de dé de durée du livre.
    await forceDice(page, 0.01);
    await card.locator('.cac-injury-shardblade').click();
    await expect.poll(() => injuryMessages(page)).toHaveLength(1);
    const [flesh] = await injuryMessages(page);
    expect(flesh).toMatchObject({ type: 'flesh_wound', total: 20, formula: '1d20 + 0 + 0' });
    await expect(card.locator('.cac-injury')).toBeDisabled();
    await expect(card.locator('.cac-injury-shardblade')).toBeDisabled();

    // La carte est celle du système : sa flèche ajoute la blessure.
    const arrow = chatCard(page, flesh!.id).locator(`[data-action="apply"]`);
    await arrow.click();
    await expect.poll(() => items(page)).toEqual([['flesh_wound', 1]]);

    // Depuis la fiche : −5 pour la blessure déjà là ; 10 au d20 fait 5, une blessure permanente.
    await openSidebarTab(page, 'actors');
    await page.locator('#actors .directory-item.actor', { hasText: WORLD.character }).click();
    const sheet = page.locator('.application.sheet.actor');
    await expect(sheet).toBeVisible();
    const button = sheet.locator('.ces-shardblade:visible').first();
    await expect(button).toBeVisible();
    expect(
      await button.evaluate((el) => el.previousElementSibling?.getAttribute('data-action')),
    ).toBe('roll-injury');
    await page.screenshot({ path: 'test-results/shardblade-fiche.png' });
    await forceDice(page, 0.5);
    await button.click();
    await expect.poll(() => injuryMessages(page)).toHaveLength(2);
    expect((await injuryMessages(page))[1]).toMatchObject({
      type: 'permanent_injury',
      total: 5,
      duration: [],
    });

    await openChat(page);
    await page.screenshot({ path: 'test-results/shardblade-blessure.png' });

    // Un changement de santé redessine la ressource : le bouton revient.
    await page.evaluate(
      (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 7 }),
      WORLD.character,
    );
    await expect(sheet.locator('.resource.hea')).toContainText('7');
    await settled(page);
    await expect(sheet.locator('.ces-shardblade:visible')).toHaveCount(1);
  },
);

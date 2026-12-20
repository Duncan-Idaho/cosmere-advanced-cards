// Jet de blessure de Shardblade (#86), par les gestes du MJ : le second bouton de la carte à 0 santé et celui de la
// fiche, puis la flèche « Apply Injury » de la carte produite. Le Stormlight Handbook est sous licence : son dossier
// (`E2E_HANDBOOK_MODULE`, voir CLAUDE.md) est extrait hors du dépôt ; sans lui, l'essai est sauté.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { moduleErrors, waitForReady } from './foundry';
import { openChat, openSidebarTab } from './gestures';
import { MODULE_ID, WORLD } from './world';

const HANDBOOK = 'cosmere-rpg-stormlight-handbook';

test.skip(!process.env.E2E_HANDBOOK_MODULE, 'E2E_HANDBOOK_MODULE : le Handbook n’est pas fourni');

/** Active ou coupe le Handbook, puis recharge la page du MJ. */
async function toggleHandbook(gm: Page, active: boolean): Promise<void> {
  await gm.evaluate(
    async ({ id, active }) => {
      await game.settings.set('core', 'moduleConfiguration', {
        ...game.settings.get('core', 'moduleConfiguration'),
        [id]: active,
      });
    },
    { id: HANDBOOK, active },
  );
  await gm.reload();
  await waitForReady(gm);
}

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

test('le MJ : jet de Shardblade depuis la carte à 0 santé, puis depuis la fiche', async ({
  gm,
}) => {
  const { page } = gm;
  try {
    await toggleHandbook(page, true);
    await openChat(page);

    // La carte à 0 santé propose les deux jets, le Shardblade à côté du classique. Le monde garde le personnage à 0.
    await page.evaluate(async (name) => {
      await game.actors.getName(name).update({ 'system.resources.hea.value': 5 });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
      await game.actors.getName(name).update({ 'system.resources.hea.value': 0 });
    }, WORLD.character);
    const card = page.locator(`#chat .cac-zero-health:has(.cac-injury-shardblade)`);
    await expect(card).toHaveCount(1);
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
    const arrow = page.locator(`#chat [data-message-id="${flesh!.id}"] [data-action="apply"]`);
    await arrow.click();
    await expect.poll(() => items(page)).toEqual([['flesh_wound', 1]]);

    // Depuis la fiche : −5 pour la blessure déjà là ; 10 au d20 fait 5, une blessure permanente.
    await openSidebarTab(page, 'actors');
    await page.locator('#actors .directory-item.actor', { hasText: WORLD.character }).click();
    const sheet = page.locator('.application.sheet.actor');
    await expect(sheet).toBeVisible();
    const button = sheet.locator('.cac-shardblade-injury:visible').first();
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
    await page.waitForTimeout(500);
    await expect(sheet.locator('.cac-shardblade-injury:visible')).toHaveCount(1);
    expect(moduleErrors(gm), 'erreurs du module chez le MJ').toEqual([]);
  } finally {
    await page.evaluate(
      async ({ name, id }) => {
        const actor = game.actors.getName(name);
        await actor.deleteEmbeddedDocuments(
          'Item',
          actor.items.filter((item: any) => item.type === 'injury').map((item: any) => item.id),
        );
        for (const status of ['unconscious', 'prone']) {
          await actor.toggleStatusEffect(status, { active: false });
        }
        await actor.update({ [`flags.-=${id}`]: null, 'system.resources.hea.value': 0 });
        await ChatMessage.deleteDocuments([], { deleteAll: true });
        for (const app of Object.values(ui.windows ?? {})) await (app as any).close();
      },
      { name: WORLD.character, id: MODULE_ID },
    );
    // Le rechargement rend aussi ses dés à la page.
    await toggleHandbook(page, false);
  }
});

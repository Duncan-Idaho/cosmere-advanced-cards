// Les infusions au fil des tours (#167) : la carte du début de tour en manuel, le compte rendu, les fins, et en auto la
// fenêtre du socle puis « Décider plus tard ».
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload, settled } from './foundry';
import { openChat } from './gestures';
import { endInfusions, rulesSettled, setAutomation, startCombat, takeTurn } from './rules';
import { SYSTEM, WORLD } from './world';

/** Deux infusions à points sur un allié et un lieu, et une sur soi ; l'investiture pour les payer. */
async function prepare(gm: Page, player: Page, mode: 'manual' | 'auto'): Promise<void> {
  await setAutomation(gm, 'manual', { 'infusion.upkeep': mode });
  await gm.evaluate(
    async ({ id, author, ally }) => {
      const actor = game.actors.getName(author);
      await actor.update({
        'system.resources.inv': { value: 5, max: { override: 5, useOverride: true } },
      });
      const api = game.modules.get(id).api.infusions;
      const upkeep = { every: 1 };
      await api.infuse(actor, {
        surge: 'adh',
        points: 3,
        into: game.actors.getName(ally).uuid,
        upkeep,
      });
      await api.infuse(actor, { surge: 'coh', points: 1, into: { location: 'la porte' }, upkeep });
      await api.infuse(actor, { surge: 'grv', points: null, into: 'self', upkeep });
    },
    { id: SYSTEM, author: WORLD.character, ally: WORLD.ally },
  );
  await startCombat(gm, [WORLD.character, WORLD.adversary]);
  await rulesSettled(gm, player);
  await takeTurn(gm, WORLD.character);
  await rulesSettled(gm, player);
  await openChat(player);
}

const points = (page: Page) =>
  page.evaluate(
    ({ id, name }) =>
      game.modules
        .get(id)
        .api.infusions.by(game.actors.getName(name))
        .map(({ surge, points }: any) => [surge, points])
        .sort(),
    { id: SYSTEM, name: WORLD.character },
  );

test.afterEach(async ({ gm, player }) => endInfusions(gm.page, player.page));

const cards = (page: Page) => page.locator('#chat .chat-log li.chat-message .cac-infusion-card');

test('manuel : arrêter, réinfuser par l’action, dépenser, compte rendu', async ({ gm, player }) => {
  await prepare(gm.page, player.page, 'manual');
  const turn = cards(player.page).filter({ hasText: 'la porte' }).first();
  await expect(turn).toContainText(WORLD.ally);
  await expect(turn).toContainText('ends on spending');

  // Sur soi : arrêtée sans coût, et la fin se dit dans la discussion.
  await turn.locator('.cac-infusion-stop').click();
  await expect
    .poll(() => points(gm.page))
    .toEqual([
      ['adh', 3],
      ['coh', 1],
    ]);
  await expect(cards(player.page).filter({ hasText: 'has ended' })).toHaveCount(1);

  // Réinfuser ouvre la fenêtre du socle : l'infusion à 1 point gardée en vie.
  await turn.locator('.cac-infusion-reinfuse').click();
  const dialog = player.page.locator('.ces-reinfuse');
  await dialog.locator('label', { hasText: 'la porte' }).click();
  await dialog.locator('input[name="points"]').fill('1');
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => points(gm.page))
    .toEqual([
      ['adh', 3],
      ['coh', 2],
    ]);

  await settled(gm.page, player.page);
  await turn.locator('.cac-infusion-spend').click();
  await expect
    .poll(() => points(gm.page))
    .toEqual([
      ['adh', 2],
      ['coh', 1],
    ]);
  await rulesSettled(gm.page, player.page);
  const report = cards(player.page).last();
  await expect(report).toContainText('2 Investiture left');
  await expect(turn.locator('.cac-infusion-spend')).toBeDisabled();
});

test('auto : la fenêtre du socle, puis notre compte rendu', async ({ gm, player }) => {
  await prepare(gm.page, player.page, 'auto');
  const dialog = player.page.locator('.ces-reinfuse');
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
  await rulesSettled(gm.page, player.page);
  await expect(cards(player.page).filter({ hasText: ': ended' })).toHaveCount(1);
  await expect(cards(player.page)).toHaveCount(1);
  await expect(cards(player.page)).toContainText('la porte');
});

/** La fenêtre du début du tour remise : le socle laisse sa carte. */
async function decideLater(gm: Page, player: Page): Promise<void> {
  await prepare(gm, player, 'auto');
  const dialog = player.locator('.ces-reinfuse');
  await dialog.locator('button[data-action="later"]').click();
  await expect(dialog).toHaveCount(0);
}

/** La dépense faite, la carte du socle en montre le résultat, et la nôtre ne le répète pas. */
async function saidOnce(gm: Page, player: Page): Promise<void> {
  await rulesSettled(gm, player);
  await expect
    .poll(() => points(gm))
    .toEqual([
      ['adh', 2],
      ['grv', null],
    ]);
  await expect(player.locator('#chat .ces-later button.ces-later-open')).toBeDisabled();
  await settled(gm, player);
  await expect(cards(player)).toHaveCount(0);
}

test('auto, « Décider plus tard » puis la fin du tour : la carte du socle seule', async ({
  gm,
  player,
}) => {
  await decideLater(gm.page, player.page);
  await reload(gm.page);
  await takeTurn(gm.page, WORLD.adversary);
  await saidOnce(gm.page, player.page);
});

test('auto, « Décider plus tard » puis depuis sa carte : la carte du socle seule', async ({
  gm,
  player,
}) => {
  await decideLater(gm.page, player.page);
  await player.page.locator('#chat .ces-later button.ces-later-open').click();
  const dialog = player.page.locator('.ces-reinfuse');
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
  await saidOnce(gm.page, player.page);
});

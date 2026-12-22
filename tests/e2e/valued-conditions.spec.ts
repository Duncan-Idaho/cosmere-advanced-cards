// États à valeur (#121), par les gestes du joueur et du MJ : la fiche et la palette du jeton demandent la valeur.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openSheet, tokenPoint } from './gestures';
import { MODULE_ID, WORLD } from './world';

const effects = (page: Page, status: string) =>
  page.evaluate(
    ({ name, status }) =>
      game.actors
        .getName(name)
        .effects.filter((effect: any) => effect.statuses.has(status))
        .map((effect: any) => effect.name as string)
        .sort() as string[],
    { name: WORLD.character, status },
  );

const agility = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.skills.agi.mod.value as number,
    WORLD.character,
  );

/** La dernière fenêtre ouverte : la précédente peut être encore en train de se fermer. */
const window_ = (page: Page) =>
  page.locator('.application.dialog:has(.cac-valued-condition)').last();

async function conditionsTab(page: Page): Promise<Locator> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="effects"]').click();
  return sheet;
}

const onSheet = (sheet: Locator, status: string) =>
  sheet.locator(`.condition[data-id="${status}"] [data-action="cycle-condition"]`).click();

/** La palette des états du jeton, ouverte par un clic droit sur lui. */
async function openPalette(page: Page): Promise<Locator> {
  const hud = page.locator('#token-hud');
  await expect(async () => {
    const { x, y } = await tokenPoint(page, WORLD.character);
    await page.mouse.move(x, y - 150);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.click(x, y, { button: 'right' });
    await expect(hud.locator('button[data-palette="effects"]')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await hud.locator('button[data-palette="effects"]').click();
  return hud;
}

test('fiche : Enhanced demande le montant et l’attribut, les tests en tiennent compte ; on en ajoute et on en retire', async ({
  gm,
  player,
}) => {
  const before = await agility(player.page);
  const sheet = await conditionsTab(player.page);
  const dialog = window_(player.page);

  // Annulé : aucun état.
  await onSheet(sheet, 'enhanced');
  await dialog.locator('[data-action="cancel"]').click();
  await expect(dialog).toHaveCount(0);
  await settled(player.page, gm.page);
  expect(await effects(player.page, 'enhanced')).toEqual([]);

  await onSheet(sheet, 'enhanced');
  await dialog.locator('input[name="amount"]').fill('2');
  await dialog.locator('select[name="attribute"]').selectOption('spd');
  await dialog.locator('[data-action="add"]').click();
  await expect.poll(() => effects(gm.page, 'enhanced')).toEqual(['Enhanced [+2 Speed]']);
  await expect.poll(() => agility(gm.page)).toBe(before + 2);

  // Déjà actif : la fenêtre ajoute un deuxième, qui se cumule.
  await expect(dialog).toHaveCount(0);
  await onSheet(sheet, 'enhanced');
  await dialog.locator('input[name="amount"]').fill('1');
  await dialog.locator('select[name="attribute"]').selectOption('str');
  await dialog.locator('[data-action="add"]').click();
  await expect
    .poll(() => effects(gm.page, 'enhanced'))
    .toEqual(['Enhanced [+1 Strength]', 'Enhanced [+2 Speed]']);

  // Retirer celui qu'on coche, l'autre reste.
  await expect(dialog).toHaveCount(0);
  await onSheet(sheet, 'enhanced');
  await dialog.locator('label', { hasText: 'Speed]' }).locator('input').check();
  await dialog.locator('[data-action="remove"]').click();
  await expect.poll(() => effects(gm.page, 'enhanced')).toEqual(['Enhanced [+1 Strength]']);
  await expect.poll(() => agility(gm.page)).toBe(before);
});

test('palette du jeton : la valeur est demandée ; une saisie invalide revient ; Exhausted inchangé', async ({
  gm,
}) => {
  const hud = await openPalette(gm.page);
  const dialog = window_(gm.page);

  await hud.locator('[data-status-id="afflicted"]').click();
  await dialog.locator('input[name="formula"]').fill('beaucoup');
  await dialog.locator('[data-action="add"]').click();
  await expect(dialog.locator('input[name="formula"]')).toHaveValue('beaucoup');
  expect(await effects(gm.page, 'afflicted')).toEqual([]);
  await dialog.locator('input[name="formula"]').fill('1d4');
  await dialog.locator('[data-action="add"]').click();
  await expect.poll(() => effects(gm.page, 'afflicted')).toEqual(['Afflicted [1d4 vital]']);

  await expect(dialog).toHaveCount(0);
  if (!(await hud.locator('[data-status-id="exhausted"]').isVisible())) await openPalette(gm.page);
  await hud.locator('[data-status-id="exhausted"]').click();
  await expect.poll(() => effects(gm.page, 'exhausted')).toEqual(['Exhausted [-1]']);
  await expect(dialog).toHaveCount(0);
});

test('hors des gestes à la main et réglage coupé : le comportement du système', async ({
  gm,
  player,
}) => {
  const dialog = window_(player.page);
  await player.page.evaluate(
    (name) => game.actors.getName(name).toggleStatusEffect('afflicted', { active: true }),
    WORLD.character,
  );
  await expect.poll(() => effects(gm.page, 'afflicted')).toEqual(['Afflicted']);
  await settled(player.page, gm.page);
  await expect(dialog).toHaveCount(0);

  await gm.page.evaluate((id) => game.settings.set(id, 'valuedConditions', false), MODULE_ID);
  await expect
    .poll(() => player.page.evaluate((id) => game.settings.get(id, 'valuedConditions'), MODULE_ID))
    .toBe(false);
  const sheet = await conditionsTab(player.page);
  await onSheet(sheet, 'afflicted');
  await expect.poll(() => effects(gm.page, 'afflicted')).toEqual([]);
  await expect(dialog).toHaveCount(0);
});

test(
  'avec Advanced Encounters : Afflicted posé à la main blesse en fin de tour',
  { tag: '@encounters' },
  async ({ gm, player }) => {
    // Le geste par le joueur : chez le MJ, les notes de version du fork couvrent le canevas.
    const health = () =>
      gm.page.evaluate(
        (name) => game.actors.getName(name).system.resources.hea.value as number,
        WORLD.character,
      );
    const sheet = await conditionsTab(player.page);
    await onSheet(sheet, 'afflicted');
    await window_(player.page).locator('[data-action="add"]').click();
    await expect.poll(() => effects(gm.page, 'afflicted')).toEqual(['Afflicted [1d4 vital]']);

    await gm.page.evaluate(async (name) => {
      const actor = game.actors.getName(name);
      await actor.update({ 'system.resources.hea.value': actor.system.resources.hea.max.value });
      const scene = game.scenes.active;
      const token = scene.tokens.getName(name);
      const combat = await (globalThis as any).Combat.create({ scene: scene.id });
      await combat.createEmbeddedDocuments('Combatant', [
        { tokenId: token.id, sceneId: scene.id, actorId: token.actorId },
      ]);
      await combat.activate();
      await combat.startCombat();
    }, WORLD.character);
    const before = await health();
    await gm.page.evaluate(async () => {
      await game.combat.setCurrentTurnFromCombatant(game.combat.turns[0]);
      await game.combat.nextTurn();
    });
    await expect.poll(health).toBeLessThan(before);
    expect(before - (await health())).toBeLessThanOrEqual(4);
  },
);

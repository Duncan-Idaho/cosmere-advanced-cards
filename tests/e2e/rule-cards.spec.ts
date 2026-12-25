// Les cartes des règles du socle, par les gestes : chaque règle en manuel (carte à bouton) puis en auto (elle agit une
// fois, la carte le dit). Le MJ et le joueur.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload } from './foundry';
import { openChat, openSheet, target } from './gestures';
import { nextRound, rulesSettled, setAutomation, startCombat, takeTurn } from './rules';
import { MODULE_ID, SYSTEM, WORLD } from './world';

const HERO = WORLD.character;

const statuses = (page: Page, name: string = HERO) =>
  page.evaluate((name) => [...game.actors.getName(name).statuses].sort() as string[], name);

const setStatus = (gm: Page, status: string, name: string = HERO, active = true) =>
  gm.evaluate(
    async ({ name, status, active }) =>
      void (await game.actors.getName(name).toggleStatusEffect(status, { active })),
    { name, status, active },
  );

/** Les cartes de règle, dans l'ordre : la règle, sa phase, à qui elle est chuchotée. */
const ruleCards = (page: Page) =>
  page.evaluate(
    (id) =>
      game.messages.contents
        .filter((message: any) => message.flags[id]?.ruleCard)
        .map((message: any) => ({
          id: message.id as string,
          rule: message.flags[id].ruleCard.request.rule as string,
          phase: message.flags[id].ruleCard.phase as string,
          whisper: message.whisper.map((user: string) => game.users.get(user).name).sort(),
        })) as { id: string; rule: string; phase: string; whisper: string[] }[],
    MODULE_ID,
  );

/** La dernière carte de cette règle, une fois arrivée chez cette page. */
async function cardOf(page: Page, rule: string) {
  await expect
    .poll(async () => (await ruleCards(page)).some((card) => card.rule === rule))
    .toBe(true);
  const card = (await ruleCards(page)).filter((card) => card.rule === rule).at(-1)!;
  await openChat(page);
  return { ...card, line: page.locator(`#chat .chat-log [data-message-id="${card.id}"]`) };
}

const count = async (page: Page, rule: string) =>
  (await ruleCards(page)).filter((card) => card.rule === rule).length;

/** Chaque dé à N faces rend `ceil((1 - u) × N)`. */
const forceDice = (page: Page, u: number) =>
  page.evaluate((u) => {
    CONFIG.Dice.randomUniform = () => u;
  }, u);

const injuries = (page: Page) =>
  page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .items.filter((item: any) => item.type === 'injury')
        .map((item: any) => [item.system.type, item.system.duration.remaining]),
    HERO,
  );

const exhausted = (page: Page) =>
  page.evaluate(
    (name) =>
      [...game.actors.getName(name).allApplicableEffects()]
        .filter((effect: any) => effect.statuses.has('exhausted') && !effect.disabled)
        .map((effect: any) => effect.system.stacks as number),
    HERO,
  );

/** Le jet de blessure depuis la fiche du joueur (20 : une plaie), puis la flèche de sa carte (3 au d8 : Exhausted). */
async function injure(page: Page) {
  const sheet = await openSheet(page);
  await forceDice(page, 0.01);
  await sheet.locator('[data-action="roll-injury"]:visible').first().click();
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  await openChat(page);
  const arrow = page.locator('#chat .chat-log [data-action="apply"]').last();
  await expect(arrow).toBeVisible();
  await forceDice(page, 0.65);
  await arrow.click();
  await expect.poll(() => injuries(page)).toHaveLength(1);
  return arrow;
}

test('blessure en manuel : le bouton de la carte tire l’effet ; la flèche n’en ajoute qu’une', async ({
  gm,
  player,
}) => {
  const arrow = await injure(player.page);
  const card = await cardOf(player.page, 'injury.state');
  expect(card.phase).toBe('due');
  expect(await exhausted(player.page)).toEqual([]);

  // Le bouton marche encore après un rechargement.
  await reload(player.page);
  await openChat(player.page);
  await forceDice(player.page, 0.65);
  await forceDice(gm.page, 0.65);
  await card.line.locator('button.cac-rule-run').click();
  await expect.poll(() => exhausted(player.page)).toEqual([2]);
  await expect(card.line.locator('button')).toHaveCount(0);

  await arrow.click();
  await rulesSettled(gm.page, player.page);
  expect(await injuries(player.page)).toHaveLength(1);
  expect(await exhausted(player.page)).toEqual([2]);
  expect(await count(gm.page, 'injury.state')).toBe(1);
});

test('blessure en auto : complétée une fois, la carte le dit', async ({ gm, player }) => {
  await setAutomation(gm.page, 'auto');
  await injure(player.page);
  await expect.poll(() => exhausted(player.page)).toEqual([2]);
  const card = await cardOf(player.page, 'injury.state');
  expect(card.phase).toBe('done');
  await expect(card.line.locator('button')).toHaveCount(0);
  await rulesSettled(gm.page, player.page);
  expect(await count(gm.page, 'injury.state')).toBe(1);
  expect(await exhausted(gm.page)).toEqual([2]);
});

async function longRest(page: Page): Promise<void> {
  const sheet = await openSheet(page);
  await sheet.locator('[data-action="long-rest"]').click();
  await page
    .locator('.application.dialog-v2, dialog.application')
    .last()
    .locator('[data-action="continue"]')
    .click();
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

test('repos long en auto : Exhausted baisse d’un niveau, annulable une fois ; en manuel, rien', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate(
    ({ id, name }) =>
      game.modules
        .get(id)
        .api.states.apply(game.actors.getName(name), 'exhausted', { value: { penalty: 2 } }),
    { id: SYSTEM, name: HERO },
  );
  await expect.poll(() => exhausted(player.page)).toEqual([2]);
  await longRest(player.page);
  await rulesSettled(gm.page, player.page);
  expect(await exhausted(player.page)).toEqual([2]);
  expect(await ruleCards(gm.page)).toEqual([]);

  await setAutomation(gm.page, 'auto');
  await longRest(player.page);
  await expect.poll(() => exhausted(player.page)).toEqual([1]);
  const card = await cardOf(player.page, 'exhausted.longRest');
  const undo = card.line.locator('button.cac-rule-undo');
  await undo.click();
  await expect.poll(() => exhausted(gm.page)).toEqual([2]);
  await expect(undo).toBeDisabled();
  expect(await count(gm.page, 'exhausted.longRest')).toBe(1);
});

test('Surprised en fin de tour : gardé en manuel ; en auto, retiré et annoncé, au MJ seul si caché', async ({
  gm,
  player,
}) => {
  await setStatus(gm.page, 'surprised');
  await startCombat(gm.page, [HERO, WORLD.adversary]);
  await takeTurn(gm.page, HERO);
  await takeTurn(gm.page, WORLD.adversary);
  await rulesSettled(gm.page, player.page);
  expect(await statuses(gm.page)).toEqual(['surprised']);
  expect(await count(gm.page, 'surprised.turnEnd')).toBe(0);

  await setAutomation(gm.page, 'auto');
  await setStatus(gm.page, 'surprised', WORLD.adversary);
  await gm.page.evaluate(async (name) => {
    await game.combat.combatants.find((one: any) => one.name === name).update({ hidden: true });
  }, WORLD.adversary);
  await nextRound(gm.page);
  await takeTurn(gm.page, HERO);
  await takeTurn(gm.page, WORLD.adversary);
  await expect.poll(() => statuses(gm.page)).toEqual([]);
  const open = await cardOf(player.page, 'surprised.turnEnd');
  expect(open.whisper).toEqual([]);

  await nextRound(gm.page);
  await expect.poll(() => count(gm.page, 'surprised.turnEnd')).toBe(2);
  expect((await cardOf(gm.page, 'surprised.turnEnd')).whisper).toEqual([WORLD.gm]);

  // L'annulation, par le joueur sur la carte de son personnage.
  await open.line.locator('button.cac-rule-undo').click();
  await expect.poll(() => statuses(gm.page)).toEqual(['surprised']);
});

/** Donne au personnage une action du socle, ou une action écrite pour l'essai. */
const giveAction = (gm: Page, action: string | object, name: string = HERO) =>
  gm.evaluate(
    async ({ pack, action, name }) => {
      const data =
        typeof action === 'string'
          ? (await game.packs.get(pack).getDocument(action)).toObject()
          : action;
      await game.actors.getName(name).createEmbeddedDocuments('Item', [data]);
    },
    { pack: `${SYSTEM}.actions`, action, name },
  );

/** Utilise une action sans jet depuis la fiche. */
async function useAction(page: Page, action: string): Promise<void> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  const before = await page.evaluate(() => game.messages.size as number);
  await sheet
    .locator('app-actor-actions-list-entry li.item', {
      has: page.locator('.name', { hasText: action }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await expect
    .poll(() => page.evaluate(() => game.messages.size as number))
    .toBeGreaterThan(before);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

test('état posé par un pouvoir sans jet : bouton en manuel, rien à cliquer en auto', async ({
  gm,
  player,
}) => {
  await giveAction(gm.page, {
    name: 'Croc-en-jambe d’essai',
    type: 'action',
    system: {
      id: 'cac-test-trip',
      description: { value: '<p>The target becomes <strong>Prone</strong>.</p>' },
      activation: { type: 'utility' },
    },
  });
  await target(player.page, WORLD.adversary);
  await useAction(player.page, 'Croc-en-jambe');
  const card = await cardOf(player.page, 'action.use');
  await expect(card.line).toContainText('Prone');
  await expect(card.line).toContainText(WORLD.adversary);
  expect(await statuses(gm.page, WORLD.adversary)).toEqual([]);
  await card.line.locator('button.cac-rule-run').click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toEqual(['prone']);
  await expect(card.line.locator('button')).toHaveCount(0);
});

test('tour fini Unconscious : le rappel utilise « Reprendre conscience »', async ({
  gm,
  player,
}) => {
  await giveAction(gm.page, 'cesRegainConscio');
  await setAutomation(gm.page, 'manual', { 'action.use': 'auto' });
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 3 }),
    HERO,
  );
  await setStatus(gm.page, 'unconscious');
  await startCombat(gm.page, [HERO, WORLD.adversary]);
  await takeTurn(gm.page, HERO);
  await takeTurn(gm.page, WORLD.adversary);
  await openChat(player.page);
  const button = player.page.locator('#chat .chat-log button.cac-regain');
  await expect(button).toHaveCount(1);
  await button.click();
  await expect.poll(() => statuses(gm.page)).not.toContain('unconscious');
  await expect(button).toBeDisabled();

  // Conscient, plus de rappel ; réglage coupé non plus.
  await nextRound(gm.page);
  await takeTurn(gm.page, HERO);
  await takeTurn(gm.page, WORLD.adversary);
  await rulesSettled(gm.page, player.page);
  await expect(button).toHaveCount(1);
});

test('réglage « Cartes de règle » coupé : la règle agit, sans carte', async ({ gm }) => {
  await gm.page.evaluate((id) => game.settings.set(id, 'ruleCards', false), MODULE_ID);
  await setAutomation(gm.page, 'auto');
  await setStatus(gm.page, 'surprised');
  await startCombat(gm.page, [HERO, WORLD.adversary]);
  await takeTurn(gm.page, HERO);
  await takeTurn(gm.page, WORLD.adversary);
  await expect.poll(() => statuses(gm.page)).toEqual([]);
  await rulesSettled(gm.page);
  expect(await ruleCards(gm.page)).toEqual([]);
});

// Les cartes des règles du socle, par les gestes : chaque règle en manuel (carte à bouton) puis en auto (elle agit une
// fois, la carte le dit). Le MJ et le joueur.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload, settled, withoutGm } from './foundry';
import { openChat, openSheet, target, chatCard, useFromSheet, applyDamage } from './gestures';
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
  return { ...card, line: chatCard(page, card.id) };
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
      game.modules.get(id).api.states.apply(game.actors.getName(name), 'exhausted', { levels: 2 }),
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
  await expect(card.line.locator('button.cac-rule-run')).toHaveCount(0);
  await expect(card.line.locator('.cac-rule-placed')).toContainText(WORLD.adversary);
});

test('état qui dépend du jet, sans dégâts : le MJ l’applique, le joueur lâche la prise depuis la carte', async ({
  gm,
  player,
}) => {
  await giveAction(gm.page, {
    name: 'Prise d’essai',
    type: 'action',
    system: {
      id: 'cac-test-grab',
      description: { value: '<p>The target becomes <strong>Restrained</strong>.</p>' },
      activation: { type: 'skill_test' },
      skillTest: { skill: 'ath', attribute: 'default' },
    },
  });
  await target(player.page, WORLD.adversary);
  await useFromSheet(player.page, 'Prise d’essai', { extraMessages: 1 });
  const card = await cardOf(player.page, 'action.use');
  await expect(card.line.locator('.cac-rule-hint')).toBeVisible();
  await expect(card.line.locator('button')).toHaveCount(0);

  const { line } = await cardOf(gm.page, 'action.use');
  await line.locator('button.cac-rule-run').click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toEqual(['restrained']);
  await expect(card.line.locator('.cac-rule-placed')).toContainText('Restrained');
  await expect(card.line.locator('.cac-rule-placed')).toContainText(WORLD.adversary);

  // Le joueur n'a pas de droits sur la cible : le socle passe par le MJ.
  const undo = card.line.locator('button.cac-rule-undo');
  await undo.click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toEqual([]);
  await expect(undo).toBeDisabled();
  await expect(card.line.locator('.cac-rule-placed')).toContainText(/removed|retiré/);
  await expect(line.locator('button.cac-rule-undo')).toBeDisabled();
});

for (const mode of ['manual', 'auto'] as const) {
  test(`tour fini Unconscious, action.use ${mode} : un clic sur le rappel`, async ({
    gm,
    player,
  }) => {
    await giveAction(gm.page, 'cesRegainConscio');
    await setAutomation(gm.page, 'manual', { 'action.use': mode });
    await gm.page.evaluate(
      (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 3 }),
      HERO,
    );
    await setStatus(gm.page, 'unconscious');
    await setStatus(gm.page, 'prone');
    await startCombat(gm.page, [HERO, WORLD.adversary]);
    await takeTurn(gm.page, HERO);
    await takeTurn(gm.page, WORLD.adversary);
    await openChat(player.page);
    const button = player.page.locator('#chat .chat-log button.cac-regain');
    await expect(button).toHaveCount(1);
    await button.click();
    await expect.poll(() => statuses(gm.page)).not.toContain('unconscious');
    await expect(button).toBeDisabled();
    await rulesSettled(gm.page, player.page);
    expect(await statuses(gm.page)).toContain('prone');
    // Pas de seconde carte à cliquer.
    await expect(player.page.locator('#chat .chat-log button.cac-rule-run')).toHaveCount(0);

    // Conscient, plus de rappel ; réglage coupé non plus.
    await nextRound(gm.page);
    await takeTurn(gm.page, HERO);
    await takeTurn(gm.page, WORLD.adversary);
    await rulesSettled(gm.page, player.page);
    await expect(button).toHaveCount(1);
  });
}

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

// Sans MJ connecté (#137) : ce que le joueur fait de son personnage se joue, s'écrit et s'annonce chez lui.

const giveBrace = (gm: Page) =>
  gm.evaluate(async (name) => {
    const pack = game.packs.get('cosmere-rpg.actions');
    const entry = (await pack.getIndex()).find((item: any) => item.name === 'Brace');
    const action = (await pack.getDocument(entry._id)).toObject();
    await game.actors.getName(name).createEmbeddedDocuments('Item', [action]);
  }, HERO);

const moveToken = (page: Page) =>
  page.evaluate(async (name) => {
    const token = canvas.tokens.placeables.find((one: any) => one.name === name);
    await token.document.update({ x: token.document.x + canvas.grid.size });
  }, HERO);

test('sans MJ, en manuel : le bouton pose Braced et la carte se met à jour ; une blessure se complète', async ({
  gm,
  player,
}) => {
  await giveBrace(gm.page);
  await withoutGm(gm.page, player.page, async () => {
    await useAction(player.page, 'Brace');
    const card = await cardOf(player.page, 'action.use');
    await card.line.locator('button.cac-rule-run').click();
    await expect.poll(() => statuses(player.page)).toEqual(['braced']);
    await expect(card.line.locator('button.cac-rule-run')).toHaveCount(0);
    expect(await count(player.page, 'action.use')).toBe(1);

    await injure(player.page);
    const injury = await cardOf(player.page, 'injury.state');
    await injury.line.locator('button.cac-rule-run').click();
    await expect.poll(() => exhausted(player.page)).toEqual([2]);
  });
});

test('sans MJ, en auto : Braced posé puis fini au déplacement, Exhausted baissé au repos et annulé', async ({
  gm,
  player,
}) => {
  await giveBrace(gm.page);
  await setAutomation(gm.page, 'auto');
  await gm.page.evaluate(
    ({ id, name }) =>
      game.modules.get(id).api.states.apply(game.actors.getName(name), 'exhausted', { levels: 2 }),
    { id: SYSTEM, name: HERO },
  );
  await expect.poll(() => exhausted(player.page)).toEqual([2]);
  await withoutGm(gm.page, player.page, async () => {
    await useAction(player.page, 'Brace');
    await expect.poll(() => statuses(player.page)).toContain('braced');
    expect((await cardOf(player.page, 'action.use')).phase).toBe('done');
    await moveToken(player.page);
    await expect.poll(() => statuses(player.page)).not.toContain('braced');

    await longRest(player.page);
    await expect.poll(() => exhausted(player.page)).toEqual([1]);
    const rest = await cardOf(player.page, 'exhausted.longRest');
    await rest.line.locator('button.cac-rule-undo').click();
    await expect.poll(() => exhausted(player.page)).toEqual([2]);
  });
  // Le MJ, revenu, retrouve une seule carte de chaque.
  expect(await count(gm.page, 'action.use')).toBe(1);
  expect(await count(gm.page, 'exhausted.longRest')).toBe(1);
});

test('sans MJ, carte écrite par le MJ : elle agit, se grise, et une autre dit ce qui a été fait', async ({
  gm,
  player,
}) => {
  await giveBrace(gm.page);
  await gm.page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.useItem(actor.items.getName('Brace'));
  }, HERO);
  const card = await cardOf(player.page, 'action.use');
  const button = card.line.locator('button.cac-rule-run');
  await withoutGm(gm.page, player.page, async () => {
    await button.click();
    await expect.poll(() => statuses(player.page)).toEqual(['braced']);
    await expect.poll(() => count(player.page, 'action.use')).toBe(2);
    await expect(button).toBeDisabled();
    await reload(player.page);
    await openChat(player.page);
    await expect(button).toBeDisabled();
  });
});

test('carte d’un adversaire écrite par le joueur à qui il est confié : le MJ seul la voit', async ({
  gm,
  player,
}) => {
  const user = await player.page.evaluate(() => game.user.id as string);
  await gm.page.evaluate(
    async ({ name, user }) => {
      const actor = game.actors.getName(name);
      await actor.update({
        [`ownership.${user}`]: 3,
        'system.resources.hea.max': { override: 5, useOverride: true },
        'system.resources.hea.value': 0,
      });
      await actor.toggleStatusEffect('unconscious', { active: true });
    },
    { name: WORLD.adversary, user },
  );
  await expect.poll(() => statuses(player.page, WORLD.adversary)).toContain('unconscious');
  // Le maximum posé, le système ne garde pas toujours la santé écrite avec lui : 0 est remis, une fois tout arrivé.
  await gm.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 0 }),
    WORLD.adversary,
  );
  const health = (page: Page) =>
    page.evaluate(
      (name) => game.actors.getName(name).system.resources.hea.value as number,
      WORLD.adversary,
    );
  await expect.poll(() => health(player.page)).toBe(0);
  await openChat(player.page);
  await player.page.evaluate(
    (name) => game.actors.getName(name).update({ 'system.resources.hea.value': 3 }),
    WORLD.adversary,
  );
  const card = await cardOf(gm.page, 'health.recover');
  expect(card.whisper).toEqual([WORLD.gm]);
  expect(
    await player.page.evaluate((id) => {
      const message = game.messages.get(id);
      return { author: message.isAuthor as boolean, visible: message.visible as boolean };
    }, card.id),
  ).toEqual({ author: true, visible: false });
  await settled(player.page);
  await expect(player.page.locator(`[data-message-id="${card.id}"]:visible`)).toHaveCount(0);
  await card.line.locator('button.cac-rule-run').click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).not.toContain('unconscious');
});

/** Une attaque d'essai qui pose Prone à la touche ou à l'effleurement, portée par le joueur sur l'adversaire. */
async function grazingAttack(gm: Page, player: Page): Promise<string> {
  await giveAction(gm, {
    name: 'Fauchage d’essai',
    type: 'action',
    system: {
      id: 'cac-test-sweep',
      activation: { type: 'skill_test' },
      skillTest: { skill: 'ath', attribute: 'default' },
      damage: { formula: '1d4', type: 'impact', skill: 'ath' },
    },
    effects: [
      {
        name: 'Fauché',
        transfer: false,
        statuses: ['prone'],
        flags: { [SYSTEM]: { apply: { target: 'targets', on: 'graze' } } },
      },
    ],
  });
  await target(player, WORLD.adversary);
  return useFromSheet(player, 'Fauchage d’essai', { extraMessages: 1 });
}

test('à la touche ou à l’effleurement : le cœur sur un effleurement pose l’état', async ({
  gm,
  player,
}) => {
  const attack = await grazingAttack(gm.page, player.page);
  const card = await cardOf(player.page, 'action.use');
  await expect(card.line).toContainText(/hit or graze|touché ou effleuré/);
  await expect(card.line.locator('.cac-rule-hint')).toBeVisible();
  await rulesSettled(gm.page, player.page);
  expect(await statuses(gm.page, WORLD.adversary)).toEqual([]);
  await applyDamage(gm.page, attack, { graze: true });
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toContain('prone');
  await expect(card.line.locator('.cac-struck-graze')).toContainText(WORLD.adversary);
  await expect(card.line.locator('.cac-rule-placed')).toContainText(WORLD.adversary);
  await expect(card.line.locator('.cac-rule-hint')).toHaveCount(0);
  await expect(card.line.locator('button.cac-rule-run')).toHaveCount(0);
  await card.line.locator('button.cac-rule-undo').click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toEqual([]);
});

test('états à l’application des dégâts coupé : le bouton de la carte pose l’état', async ({
  gm,
  player,
}) => {
  await gm.page.evaluate((id) => game.settings.set(id, 'statesOnDamage', false), MODULE_ID);
  const attack = await grazingAttack(gm.page, player.page);
  const card = await cardOf(player.page, 'action.use');
  await applyDamage(gm.page, attack, { graze: false });
  await expect(card.line.locator('.cac-struck-hit')).toContainText(WORLD.adversary);
  await rulesSettled(gm.page, player.page);
  expect(await statuses(gm.page, WORLD.adversary)).toEqual([]);
  await card.line.locator('button.cac-rule-run').click();
  await expect.poll(() => statuses(gm.page, WORLD.adversary)).toContain('prone');
});

const TAP = 'Puiser d’essai';

/** Une action payée d'1 de focus, dont l'effet dure les rangs en Athletics (1) et que l'action maintient. */
const tapAction = {
  name: TAP,
  type: 'action',
  system: {
    id: 'cac-test-tap',
    activation: {
      type: 'utility',
      cost: { type: 'act', value: 1 },
      consumption: [
        {
          type: 'resource',
          resource: 'foc',
          value: { min: 1, max: 1, actual: 1 },
          matchDocument: {
            steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
          },
        },
      ],
    },
  },
  flags: { [SYSTEM]: { action: { maintain: { cost: { type: 'fre' } } } } },
  effects: [
    {
      name: 'Ouïe fine',
      transfer: false,
      flags: {
        [SYSTEM]: {
          apply: {
            target: 'self',
            on: 'use',
            duration: { value: { ranks: 'ath' }, units: 'rounds' },
          },
        },
      },
    },
  ],
};

/** La durée de l'effet posé, en rounds. */
const lasting = (page: Page) =>
  page.evaluate(
    ({ id, name }) =>
      [...game.actors.getName(name).effects]
        .filter((effect: any) => effect.flags[id]?.maintain)
        .map(
          (effect: any) =>
            (effect.flags[id].duration?.value ?? effect.duration.value) as number | null,
        ),
    { id: SYSTEM, name: HERO },
  );

const focus = (page: Page) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.foc.value as number, HERO);

/** La dépense que le système demande, acceptée ou abandonnée. */
async function pay(page: Page, accept = true) {
  const ok = page.getByRole('button', { name: 'Continue' });
  await expect(ok).toBeVisible();
  if (accept) await ok.click();
  else await page.locator('.application:has(button:text-is("Continue"))').last().press('Escape');
  await expect(ok).toHaveCount(0);
}

async function tapFromSheet(page: Page) {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  await sheet
    .locator('app-actor-actions-list-entry li.item', {
      has: page.locator('.name', { hasText: TAP }),
    })
    .locator('[data-action="use-item"]')
    .click();
  await pay(page);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

/** Le round suivant, jusqu'au tour du héros : ses effets qui finissent y sont à maintenir. */
async function heroTurn(gm: Page, player: Page) {
  await nextRound(gm);
  await takeTurn(gm, HERO);
  await rulesSettled(gm, player);
}

async function endHeroTurn(gm: Page, player: Page) {
  await takeTurn(gm, WORLD.adversary);
  await rulesSettled(gm, player);
}

test('maintenir en manuel : la carte au tour où l’effet finit ; le clic utilise l’action', async ({
  gm,
  player,
}) => {
  await giveAction(gm.page, tapAction);
  await gm.page.evaluate(
    (name) =>
      game.actors.getName(name).update({
        'system.skills.ath.rank': 1,
        'system.resources.foc.value': 4,
      }),
    HERO,
  );
  await startCombat(gm.page, [HERO, WORLD.adversary]);
  await takeTurn(gm.page, HERO);
  await rulesSettled(gm.page, player.page);

  await tapFromSheet(player.page);
  const use = await cardOf(player.page, 'action.use');
  await use.line.locator('button.cac-rule-run').click();
  await expect.poll(() => lasting(gm.page)).toEqual([1]);
  await endHeroTurn(gm.page, player.page);
  expect(await count(gm.page, 'action.maintain')).toBe(0);

  await heroTurn(gm.page, player.page);
  expect(await count(gm.page, 'action.maintain')).toBe(1);
  const card = await cardOf(player.page, 'action.maintain');
  expect(card.whisper).toContain(WORLD.player);
  const button = card.line.locator('button.cac-rule-run');
  const seen = await cardOf(gm.page, 'action.maintain');

  // Dépense abandonnée : rien de maintenu, le bouton reste.
  await button.click();
  await pay(player.page, false);
  await expect(button).toBeEnabled();
  expect(await lasting(gm.page)).toEqual([1]);

  const uses = await count(gm.page, 'action.use');
  await button.click();
  await pay(player.page);
  await expect.poll(() => lasting(gm.page)).toEqual([2]);
  await rulesSettled(gm.page, player.page);
  expect(await focus(gm.page)).toBe(2);
  // Le joueur ne change pas la carte du MJ : elle se grise, sans carte de plus.
  await expect(button).toBeDisabled();
  await expect(seen.line.locator('button.cac-rule-run')).toBeDisabled();
  expect(await count(gm.page, 'action.maintain')).toBe(1);
  expect(await count(gm.page, 'action.use')).toBe(uses);
  await endHeroTurn(gm.page, player.page);
  expect(await lasting(gm.page)).toEqual([2]);

  // Utilisée depuis la fiche pendant que la carte attend : le bouton ne la fait pas payer deux fois.
  await heroTurn(gm.page, player.page);
  await expect.poll(() => count(player.page, 'action.maintain')).toBe(2);
  const next = await cardOf(player.page, 'action.maintain');
  await expect(next.line.locator('button.cac-rule-run')).toBeEnabled();
  await tapFromSheet(player.page);
  await expect(next.line.locator('button.cac-rule-run')).toBeDisabled();
  await expect(next.line.locator('.cac-rule-hint')).toBeVisible();
});

test('maintenir en manuel, sans clic : l’effet finit avec le tour', async ({ gm, player }) => {
  await giveAction(gm.page, tapAction);
  await gm.page.evaluate(
    (name) =>
      game.actors.getName(name).update({
        'system.skills.ath.rank': 1,
        'system.resources.foc.value': 4,
      }),
    HERO,
  );
  await startCombat(gm.page, [HERO, WORLD.adversary]);
  await takeTurn(gm.page, HERO);
  await rulesSettled(gm.page, player.page);
  await tapFromSheet(player.page);
  const use = await cardOf(player.page, 'action.use');
  await use.line.locator('button.cac-rule-run').click();
  await expect.poll(() => lasting(gm.page)).toEqual([1]);
  await endHeroTurn(gm.page, player.page);

  await heroTurn(gm.page, player.page);
  await expect.poll(() => count(gm.page, 'action.maintain')).toBe(1);
  expect(await lasting(gm.page)).toEqual([1]);
  await endHeroTurn(gm.page, player.page);
  await expect.poll(() => lasting(gm.page)).toEqual([]);
});

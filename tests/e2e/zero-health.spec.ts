// Santé à 0 (#53, #54, #55), par les gestes : la santé saisie sur la fiche, les boutons de la carte. Le MJ et le joueur.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openChat, openSidebarTab, openSheet } from './gestures';
import { attendrePret } from './kit/foundry.mjs';
import { MODULE_ID, WORLD } from './world';

const HEALTH = 5;

const sheetOf = (page: Page) => page.locator('.application.sheet.actor');

async function openSheetAsGm(gm: Page): Promise<void> {
  await openSidebarTab(gm, 'actors');
  await gm.locator('#actors .directory-item.actor', { hasText: WORLD.character }).click();
}

async function openSheetAsPlayer(player: Page): Promise<void> {
  await openSheet(player);
}

/** Saisit la santé sur la fiche ouverte, puis la ferme. */
async function typeHealth(page: Page, value: number): Promise<void> {
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  await sheet.locator('.resource.hea .bar').click();
  const input = sheet.locator('.resource.hea input');
  await input.fill(String(value));
  await input.press('Tab');
  await expect.poll(() => character(page).then((c) => c.health)).toBe(value);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

const character = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    return {
      health: actor.system.resources.hea.value as number,
      statuses: [...actor.statuses].sort() as string[],
    };
  }, WORLD.character);

/** Les cartes de la fonction, et les jets de blessure du système. */
const cards = (page: Page) =>
  page.evaluate((id) => {
    const messages = game.messages.contents as any[];
    return {
      falls: messages.filter((m) => m.flags[id]?.zeroHealth).map((m) => m.id as string),
      injuries: messages.filter((m) => m.flags['cosmere-rpg']?.message?.type === 'injury').length,
    };
  }, MODULE_ID);

/** Les petites cartes du retour au-dessus de 0. */
const recoveries = (page: Page) =>
  page.evaluate(
    (id) =>
      (game.messages.contents as any[])
        .filter((m) => m.flags[id]?.ruleCard?.request.rule === 'health.recover')
        .map((m) => m.id as string),
    MODULE_ID,
  );

const cardButton = (
  page: Page,
  id: string,
  name: 'unconscious' | 'injury' | 'defeated' | 'rule-run',
) => page.locator(`#chat [data-message-id="${id}"] button.cac-${name}`);

async function prepare(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ name, health }) => {
      await game.actors.getName(name).update({ 'system.resources.hea.value': health });
      await ChatMessage.deleteDocuments([], { deleteAll: true });
    },
    { name: WORLD.character, health: HEALTH },
  );
}

/** La chute, puis les deux boutons, depuis la page de `actor`. */
async function playFall(actor: Page, open: (page: Page) => Promise<void>): Promise<string> {
  await open(actor);
  await typeHealth(actor, 0);
  await expect.poll(() => cards(actor).then((c) => c.falls.length)).toBe(1);
  const [id] = (await cards(actor)).falls;

  await openChat(actor);
  await cardButton(actor, id!, 'unconscious').click();
  await expect.poll(() => character(actor).then((c) => c.statuses)).toContain('prone');
  expect((await character(actor)).statuses).toContain('unconscious');
  await expect(cardButton(actor, id!, 'unconscious')).toBeDisabled();

  await cardButton(actor, id!, 'injury').click();
  await expect.poll(() => cards(actor).then((c) => c.injuries)).toBe(1);
  await expect(cardButton(actor, id!, 'injury')).toBeDisabled();
  return id!;
}

test('le MJ : chute à 0 depuis la fiche, Unconscious, blessure, puis dégât à 0', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  const id = await playFall(gm.page, openSheetAsGm);

  // Le propriétaire voit la carte, dans son état.
  await openChat(player.page);
  await expect(cardButton(player.page, id, 'injury')).toBeDisabled();

  // Un dégât reçu à 0 : la carte revient avec le seul jet de blessure ; le joueur, qui n'est pas son auteur, le lance.
  await gm.page.evaluate(async (name) => {
    await game.actors.getName(name).applyDamage([{ amount: 20, type: 'keen' }]);
  }, WORLD.character);
  await expect.poll(() => cards(gm.page).then((c) => c.falls.length)).toBe(2);
  const hit = (await cards(gm.page)).falls[1]!;
  await expect(cardButton(player.page, hit, 'unconscious')).toHaveCount(0);
  await cardButton(player.page, hit, 'injury').click();
  await expect.poll(() => cards(gm.page).then((c) => c.injuries)).toBe(2);
  await openChat(gm.page);
  await expect(cardButton(gm.page, hit, 'injury')).toBeDisabled();

  // Au-dessus de 0, les cartes restent.
  await openSheetAsGm(gm.page);
  await typeHealth(gm.page, 3);
  await openChat(gm.page);
  await expect(cardButton(gm.page, id, 'unconscious')).toBeDisabled();
  expect((await cards(gm.page)).falls).toHaveLength(2);
});

test('le joueur : chute à 0 depuis la fiche, Unconscious, blessure', async ({ gm, player }) => {
  await prepare(gm.page);
  await playFall(player.page, openSheetAsPlayer);
  expect((await cards(gm.page)).falls).toHaveLength(1);
});

test('sans MJ connecté : Unconscious et le jet de blessure, par le joueur', async ({
  gm,
  player,
}) => {
  await prepare(gm.page);
  const url = gm.page.url();
  // Le MJ quitte vraiment le monde.
  await gm.page.goto('about:blank');
  try {
    await expect.poll(() => player.page.evaluate(() => game.users.activeGM === null)).toBe(true);
    await playFall(player.page, openSheetAsPlayer);
    expect((await character(player.page)).statuses).toEqual(['prone', 'unconscious']);
  } finally {
    await gm.page.goto(url);
    await attendrePret(gm.page);
    await gm.page.waitForFunction(() => canvas.ready === true);
  }
  await expect
    .poll(() => character(gm.page).then((c) => c.statuses))
    .toEqual(['prone', 'unconscious']);
});

test('dégâts annulés : la petite carte retire Unconscious, pas Prone', async ({ gm, player }) => {
  await prepare(gm.page);
  await openChat(gm.page);
  await gm.page.evaluate(async (name) => {
    await game.actors.getName(name).applyDamage([{ amount: 40, type: 'keen' }]);
  }, WORLD.character);
  await expect.poll(() => cards(gm.page).then((c) => c.falls.length)).toBe(1);
  const [fall] = (await cards(gm.page)).falls;
  await cardButton(gm.page, fall!, 'unconscious').click();
  await expect.poll(() => character(gm.page).then((c) => c.statuses)).toContain('prone');

  // L'annulation depuis la carte de dégâts du système.
  await gm.page.locator('#chat [data-action="undo"]:visible').click();
  await expect.poll(() => character(gm.page).then((c) => c.health)).toBe(HEALTH);
  await expect.poll(() => recoveries(gm.page).then((r) => r.length)).toBe(1);
  const [recovery] = await recoveries(gm.page);
  await expect(cardButton(gm.page, fall!, 'unconscious')).toBeDisabled();
  await expect(cardButton(gm.page, fall!, 'injury')).toBeDisabled();

  await openChat(player.page);
  await cardButton(player.page, recovery!, 'rule-run').click();
  await expect.poll(() => character(gm.page).then((c) => c.statuses)).toEqual(['prone']);
  // La règle jouée, la carte le dit et n'a plus de bouton.
  await expect(cardButton(gm.page, recovery!, 'rule-run')).toHaveCount(0);
  await gm.page.screenshot({ path: 'test-results/zero-health-retour.png' });
});

/** Deux jetons non liés du même adversaire, à 5 de santé, le premier dans un combat. Rend leurs identifiants. */
const prepareTwins = (gm: Page) =>
  gm.evaluate(
    async ({ name, health }) => {
      await ChatMessage.deleteDocuments([], { deleteAll: true });
      const actor = game.actors.getName(name);
      const scene = game.scenes.active;
      const tokens = await scene.createEmbeddedDocuments(
        'Token',
        [1, 2].map((n) => ({
          name: `Jumeau ${n}`,
          actorId: actor.id,
          actorLink: false,
          x: 1300 + n * 100,
          y: 800,
        })),
      );
      for (const token of tokens) {
        // Un adversaire neuf n'a pas de santé : le maximum est saisi à la main.
        await token.actor.update({
          'system.resources.hea.max': { override: health, useOverride: true },
          'system.resources.hea.value': health,
        });
      }
      const combat = await Combat.create({ scene: scene.id, active: true });
      await combat.createEmbeddedDocuments('Combatant', [
        { tokenId: tokens[0].id, sceneId: scene.id, actorId: actor.id },
      ]);
      return tokens.map((token: any) => token.id as string);
    },
    { name: WORLD.adversary, health: HEALTH },
  );

const twins = (gm: Page, ids: string[]) =>
  gm.evaluate((ids) => {
    const combatants = [...game.combats].flatMap((c: any) => [...c.combatants]) as any[];
    return ids.map((id) => ({
      statuses: [...game.scenes.active.tokens.get(id).actor.statuses].sort() as string[],
      defeated: combatants.filter((c) => c.tokenId === id).map((c) => c.defeated as boolean),
    }));
  }, ids);

test('les PNJ : cartes et blessure pour le MJ seul, chaque bouton sur son jeton', async ({
  gm,
  player,
}) => {
  let ids: string[] = [];
  ids = await prepareTwins(gm.page);
  await openChat(player.page);
  await gm.page.evaluate(async (ids) => {
    for (const id of ids) {
      await game.scenes.active.tokens.get(id).actor.applyDamage([{ amount: 40, type: 'keen' }]);
    }
  }, ids);
  await expect.poll(() => cards(gm.page).then((c) => c.falls.length)).toBe(2);
  const [first, second] = await gm.page.evaluate(
    ({ ids, module }) =>
      ids.map(
        (id) =>
          (game.messages.contents as any[]).find((m) =>
            m.flags[module]?.zeroHealth?.actor.includes(`.Token.${id}.`),
          ).id as string,
      ),
    { ids, module: MODULE_ID },
  );

  await openChat(gm.page);
  await cardButton(gm.page, first!, 'defeated').click();
  await expect
    .poll(() => twins(gm.page, ids))
    .toEqual([
      { statuses: ['dead'], defeated: [true] },
      { statuses: [], defeated: [] },
    ]);
  // En petite icône, comme les autres états, pas en grand sur le jeton.
  const overlays = await gm.page.evaluate(
    (id) =>
      [...game.scenes.active.tokens.get(id).actor.appliedEffects].map(
        (effect: any) => !!effect.flags.core?.overlay,
      ),
    ids[0]!,
  );
  expect(overlays).toEqual([false]);
  await expect(cardButton(gm.page, first!, 'defeated')).toBeDisabled();
  await expect(cardButton(gm.page, second!, 'defeated')).toBeEnabled();

  await cardButton(gm.page, second!, 'unconscious').click();
  await expect.poll(() => twins(gm.page, ids).then((t) => t[1]!.statuses)).toContain('prone');
  expect((await twins(gm.page, ids))[0]!.statuses).toEqual(['dead']);

  // 20 au d20 : la blessure n'est pas la mort, sa flèche ajoute la blessure et lance l'effet.
  const random = await gm.page.evaluateHandle(() => CONFIG.Dice.randomUniform);
  await gm.page.evaluate(() => {
    CONFIG.Dice.randomUniform = () => 0.01;
  });
  await cardButton(gm.page, second!, 'injury').click();
  await expect.poll(() => cards(gm.page).then((c) => c.injuries)).toBe(1);
  const injury = await gm.page.evaluate(() => {
    const message = (game.messages.contents as any[]).find(
      (m) => m.flags['cosmere-rpg']?.message?.type === 'injury',
    );
    return { id: message.id as string, token: message.speaker.token as string };
  });
  expect(injury.token).toBe(ids[1]);
  const line = (page: Page, id: string) => page.locator(`#chat [data-message-id="${id}"]`);
  await expect(line(gm.page, injury.id)).toBeVisible();
  const count = await gm.page.evaluate(() => game.messages.size as number);
  await line(gm.page, injury.id).locator('[data-action="apply"]').click();
  await expect.poll(() => gm.page.evaluate(() => game.messages.size as number)).toBe(count + 1);
  const effect = await gm.page.evaluate(() => game.messages.contents.at(-1).id as string);
  await gm.page.evaluate((original) => {
    CONFIG.Dice.randomUniform = original;
  }, random);
  await gm.page.screenshot({ path: 'test-results/zero-health-pnj-mj.png' });

  // Chez le joueur, ni carte ni jet : seuls les messages de dégâts du système s'affichent.
  for (const id of [first!, second!, injury.id, effect]) {
    await expect.poll(() => player.page.evaluate((id) => !!game.messages.get(id), id)).toBe(true);
    await expect(player.page.locator(`[data-message-id="${id}"]:visible`)).toHaveCount(0);
  }
  const shown = await player.page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-message-id]')]
      .filter((element) => element.offsetParent !== null)
      .map(
        (element) =>
          game.messages.get(element.dataset.messageId).flags['cosmere-rpg']?.message?.type,
      ),
  );
  expect(shown.filter((type) => type !== 'taken')).toEqual([]);
  await player.page.screenshot({ path: 'test-results/zero-health-pnj-joueur.png' });

  // Le joueur, à qui le PNJ est confié, le soigne : il est l'auteur de la petite carte et ne la voit pas.
  const playerId = await player.page.evaluate(() => game.user.id as string);
  const own = (level: number) =>
    gm.page.evaluate(
      async ({ name, user, level }) => {
        await game.actors.getName(name).update({ [`ownership.${user}`]: level });
      },
      { name: WORLD.adversary, user: playerId, level },
    );
  await own(3);
  try {
    await expect
      .poll(() =>
        player.page.evaluate((id) => game.scenes.active.tokens.get(id).actor.isOwner, ids[1]!),
      )
      .toBe(true);
    await player.page.evaluate(async (id) => {
      await game.scenes.active.tokens.get(id).actor.update({ 'system.resources.hea.value': 2 });
    }, ids[1]!);
    await expect.poll(() => recoveries(gm.page).then((r) => r.length)).toBe(1);
    const [recovery] = await recoveries(gm.page);
    await expect
      .poll(() => player.page.evaluate((id) => !!game.messages.get(id), recovery!))
      .toBe(true);
    await expect(player.page.locator(`[data-message-id="${recovery}"]:visible`)).toHaveCount(0);
    await cardButton(gm.page, recovery!, 'rule-run').click();
    await expect.poll(() => twins(gm.page, ids).then((t) => t[1]!.statuses)).toEqual(['prone']);
  } finally {
    await own(0);
  }
});

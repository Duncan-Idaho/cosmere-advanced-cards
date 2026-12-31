// Les surges d'une traite (#169), par les gestes du joueur et du MJ : le test puis la pose avec les actions du socle, la
// précision de ce qui est raidi, le soin au tour du porteur, *Tension Parry* et *Rigged Weaponry*.
import type { Page } from '@playwright/test';
import { expect, moduleErrors, test } from './fixtures';
import { reload, settled } from './foundry';
import { applyDamage, chatCard, openChat, target, targetNames, useFromSheet } from './gestures';
import { button, confirmCard, invested, made, use, validate, window, zone } from './infusing';
import { connecter, quitter } from './kit/foundry.mjs';
import { endInfusions, rulesSettled, setAutomation, startCombat, takeTurn } from './rules';
import { MODULE_ID, SYSTEM, WORLD } from './world';

const INVESTED = 5;
const FLIGHT = 'Gravitation: Flight';
const RIGID = 'Tension: Rigid Clothing';
const SECOND = 'Second joueur d’essai';
const BLADE = 'Lame d’essai';

const inv = (value: number) => ({
  type: 'resource',
  resource: 'inv',
  value: { min: 1, max: -1, actual: value },
  matchDocument: {
    steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
  },
});

/** Une action d'essai sans test, qui infuse et pose cet effet. */
const infusing = (name: string, id: string, infuses: object, change?: object) => ({
  name,
  type: 'action',
  system: {
    id,
    activation: { type: 'utility', cost: { type: 'act', value: 1 }, consumption: [inv(1)] },
  },
  flags: { [SYSTEM]: { action: { infuses } } },
  effects: change
    ? [
        {
          name,
          transfer: false,
          changes: [change],
          flags: { [SYSTEM]: { apply: { target: 'targets', on: 'infuse' } } },
        },
      ]
    : [],
});

const DOOR = infusing('Coller une porte', 'e2e-porte', { surge: 'adh', into: ['location'] });
/** Le modificateur est celui de l'auteur : Strength 2 et ses rangs d'Athletics. */
const REGROW = infusing(
  'Régénérer',
  'e2e-regenerer',
  { surge: 'prg', into: ['character'], upkeep: { every: 1 } },
  {
    key: `flags.${SYSTEM}.healing`,
    mode: 2,
    value: JSON.stringify({ formula: '1d1 + @skills.ath.mod' }),
  },
);
const HARDEN = infusing(
  'Durcir',
  'e2e-durcir',
  { surge: 'tsn', into: ['self', 'character'] },
  { key: 'system.defenses.phy.bonus', mode: 2, value: '2' },
);
const talent = (name: string, id: string) => ({ name, type: 'talent', system: { id } });
const WEAPON = {
  name: BLADE,
  type: 'weapon',
  system: {
    id: 'e2e-blade',
    equipped: true,
    equip: { hand: 'main_hand' },
    attack: { type: 'melee' },
    strike: { skill: 'lwp' },
    damage: { formula: '1d4', type: 'keen' },
  },
};

/** L'investiture, les objets, et les actions du socle nommées : leur test prend Athletics, sans le Handbook. */
async function equip(
  gm: Page,
  name: string,
  { actions = [], items = [] }: { actions?: string[]; items?: object[] },
): Promise<void> {
  await gm.evaluate(
    async ({ id, name, actions, items, invested }) => {
      const actor = game.actors.getName(name);
      const pack = await game.packs.get(`${id}.actions`).getDocuments();
      const taken = actions.map((action) => {
        const data = pack.find((item: any) => item.name === action).toObject();
        if (data.system.activation.type === 'skill_test') {
          data.system.activation.skill = 'ath';
          data.system.skillTest = { ...data.system.skillTest, skill: 'ath' };
        }
        return data;
      });
      await actor.createEmbeddedDocuments('Item', [...taken, ...items]);
      await actor.update({
        'system.resources.inv': { value: invested, max: { override: invested, useOverride: true } },
        'system.resources.foc.max.override': 4,
        'system.resources.foc.value': 4,
      });
    },
    { id: SYSTEM, name, actions, items, invested: INVESTED },
  );
}

const hasStatus = (page: Page, name: string, status: string) =>
  page.evaluate(({ name, status }) => game.actors.getName(name).statuses.has(status) as boolean, {
    name,
    status,
  });

const flying = (page: Page, name: string) =>
  page.evaluate(
    (name) => (game.actors.getName(name).system.movement.fly.rate?.value ?? 0) as number,
    name,
  );

test.afterEach(async ({ gm, player }) => endInfusions(gm.page, player.page));

test('test raté : tout est rendu ; réussi : l’état est posé, et « Préciser » ne change que la carte', async ({
  gm,
  player,
}) => {
  await equip(gm.page, WORLD.character, { actions: [RIGID] });
  await settled(gm.page, player.page);
  await target(player.page, WORLD.adversary);

  const missed = await use(player.page, RIGID, 2, { tested: true });
  await expect.poll(() => invested(gm.page)).toBe(INVESTED - 2);
  expect(await made(gm.page)).toEqual([]);
  await openChat(gm.page);
  await button(zone(gm.page, missed), 'refuse').click();
  await expect.poll(() => invested(player.page)).toBe(INVESTED);
  expect(await made(gm.page)).toEqual([]);
  expect(await hasStatus(gm.page, WORLD.adversary, 'slowed')).toBe(false);

  const hit = await use(player.page, RIGID, 2, { tested: true });
  await button(zone(player.page, hit), 'infuse').click();
  await button(confirmCard(gm.page), 'confirm').click();
  await expect.poll(() => made(player.page)).toEqual([[WORLD.adversary, 2]]);
  await expect.poll(() => hasStatus(gm.page, WORLD.adversary, 'slowed')).toBe(true);
  expect(await invested(player.page)).toBe(INVESTED - 2);

  await button(zone(player.page, hit), 'detail').click();
  const detail = player.page.locator('.cac-detail-window');
  await detail.locator('[name="detail"]').fill('sa cape');
  await detail.locator('button[data-action="ok"]').click();
  await expect(detail).toHaveCount(0);
  await expect(zone(player.page, hit)).toContainText(`${WORLD.adversary} (sa cape)`);
  await expect(zone(gm.page, hit)).toContainText(`${WORLD.adversary} (sa cape)`);
  expect(await made(gm.page)).toEqual([[WORLD.adversary, 2]]);
});

test('vol : posé sans clic en auto ; en manuel, par l’accord de l’autre joueur, propriétaire de la cible', async ({
  gm,
  player,
}) => {
  await setAutomation(gm.page, 'manual', { 'infusion.place': 'auto' });
  await equip(gm.page, WORLD.character, { actions: [FLIGHT] });
  // L'allié passe à un second joueur : le premier n'a plus que son personnage.
  await gm.page.evaluate(
    async ({ ally, player, second }) => {
      const { id } = await User.create({ name: second, role: CONST.USER_ROLES.PLAYER });
      await game.actors
        .getName(ally)
        .update({ ownership: { [game.users.getName(player).id]: 0, [id]: 3 } });
    },
    { ally: WORLD.ally, player: WORLD.player, second: SECOND },
  );
  const second = await connecter(
    gm.context.browser()!,
    process.env.FOUNDRY_BANCS_INSTANCE!,
    SECOND,
  );
  try {
    await settled(gm.page, player.page, second.page);
    await target(player.page, WORLD.ally);
    await use(player.page, FLIGHT, 1);
    await expect.poll(() => made(player.page)).toEqual([[WORLD.ally, 1]]);
    await expect.poll(() => flying(gm.page, WORLD.ally)).toBe(25);
    await endInfusions(gm.page, player.page);

    await setAutomation(gm.page, 'manual');
    await settled(gm.page, player.page, second.page);
    await use(player.page, FLIGHT, 1);
    await settled(player.page, gm.page, second.page);
    expect(await made(gm.page)).toEqual([]);
    await openChat(second.page);
    await button(confirmCard(second.page), 'confirm').click();
    await expect.poll(() => made(gm.page)).toEqual([[WORLD.ally, 1]]);
    await expect.poll(() => flying(player.page, WORLD.ally)).toBe(25);
    expect(moduleErrors(second.erreurs), 'erreurs du module chez le second joueur').toEqual([]);
  } finally {
    await quitter(second);
    await gm.page.evaluate((name) => game.users.getName(name).delete(), SECOND);
  }
});

test('un lieu : nommé par le joueur, sans accord en auto', async ({ gm, player }) => {
  await setAutomation(gm.page, 'manual', { 'infusion.place': 'auto' });
  await equip(gm.page, WORLD.character, { items: [DOOR] });
  await settled(gm.page, player.page);
  const id = await use(player.page, DOOR.name, 1);
  await button(zone(player.page, id), 'infuse').click();
  await window(player.page).locator('[name="name"]').fill('la porte');
  await validate(player.page);
  await expect(zone(player.page, id)).toContainText('la porte');
  await expect
    .poll(() =>
      gm.page.evaluate(
        ({ id, name }) =>
          game.modules
            .get(id)
            .api.infusions.by(game.actors.getName(name))
            .map(({ location, points }: any) => [location, points]),
        { id: SYSTEM, name: WORLD.character },
      ),
    )
    .toEqual([['la porte', 1]]);
});

const health = (page: Page) =>
  page.evaluate(
    (name) => game.actors.getName(name).system.resources.hea.value as number,
    WORLD.ally,
  );

/** L'allié blessé porte le soin du personnage, et le combat commence. */
async function regrow(gm: Page, player: Page, mode: 'manual' | 'auto'): Promise<void> {
  await setAutomation(gm, 'manual', { 'infusion.heal': mode });
  await equip(gm, WORLD.character, { items: [REGROW] });
  await gm.evaluate(
    async ({ id, author, ally }) => {
      const bearer = game.actors.getName(ally);
      await bearer.update({ 'system.resources.hea.max': { override: 60, useOverride: true } });
      await bearer.update({ 'system.resources.hea.value': 5 });
      const actor = game.actors.getName(author);
      const origin = actor.items.find((item: any) => item.system.id === 'e2e-regenerer').uuid;
      const { ok } = await game.modules
        .get(id)
        .api.infusions.infuse(actor, { surge: 'prg', points: 2, into: bearer.uuid, origin });
      if (!ok) throw new Error('infusion refusée');
      // Après la pose : le soin se lit au début du tour, 1 + 2 de Strength + 2 rangs.
      await actor.update({ 'system.skills.ath.rank': 2 });
    },
    { id: SYSTEM, author: WORLD.character, ally: WORLD.ally },
  );
  await startCombat(gm, [WORLD.character, WORLD.ally]);
  await rulesSettled(gm, player);
  await openChat(player);
}

/** Retour avant le tour de l'allié, qui le reprend. */
async function rewind(gm: Page, player: Page): Promise<void> {
  await gm.evaluate(async (name) => {
    await game.combat.combatants.find((one: any) => one.name === name).resetActivation();
  }, WORLD.ally);
  await rulesSettled(gm, player);
  await takeTurn(gm, WORLD.ally);
  await rulesSettled(gm, player);
}

test('soin en manuel : un bouton au tour de la cible, une seule fois malgré un retour et un rechargement', async ({
  gm,
  player,
}) => {
  await regrow(gm.page, player.page, 'manual');
  await takeTurn(gm.page, WORLD.ally);
  await rulesSettled(gm.page, player.page);
  expect(await health(gm.page)).toBe(5);
  const card = player.page.locator('#chat .chat-log .cac-infusion-heal');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(WORLD.ally);
  await expect(card).not.toContainText(WORLD.character);

  await reload(player.page);
  await openChat(player.page);
  await card.locator('.cac-infusion-heal-run').click();
  await expect.poll(() => health(gm.page)).toBe(10);
  await expect(card.locator('.cac-infusion-heal-run')).toBeDisabled();

  await rewind(gm.page, player.page);
  await reload(player.page);
  await openChat(player.page);
  await expect(card.first().locator('.cac-infusion-heal-run')).toBeDisabled();
  await expect(card).toHaveCount(1);
  expect(await health(gm.page)).toBe(10);
});

test('soin en auto : la valeur se lit dans la discussion, une seule fois malgré un retour', async ({
  gm,
  player,
}) => {
  await regrow(gm.page, player.page, 'auto');
  await takeTurn(gm.page, WORLD.ally);
  await expect.poll(() => health(gm.page)).toBe(10);
  await rulesSettled(gm.page, player.page);
  await expect(player.page.locator('#chat .chat-log .cac-infusion-heal')).toHaveCount(0);
  await player.page.screenshot({ path: 'test-results/soin-auto.png' });
  // Les cartes du système : le jet, puis le soin reçu.
  const cards = player.page.locator('#chat .chat-log li.chat-message .chat-card');
  await expect(cards.filter({ hasText: /(^|\D)5(\D|$)/ })).toHaveCount(2);
  await rewind(gm.page, player.page);
  expect(await health(gm.page)).toBe(10);
});

/** Le d20 du MJ donne toujours 10 : l'attaque fait 10, plus ce qu'on ajoute. */
const fixDice = (page: Page) =>
  page.evaluate(() => {
    (window as any).CONFIG.Dice.randomUniform = () => 0.5;
  });

const totalOf = (page: Page, id: string) =>
  page.evaluate((id) => game.messages.get(id).d20Rolls[0].total as number, id);

/** Le MJ frappe ce personnage, dont la défense physique est d'un point sous le total. */
async function strike(gm: Page, name: string, attacker: string = WORLD.adversary) {
  // La touche T bascule : la cible reste d'une frappe à l'autre.
  if ((await targetNames(gm)).join() !== name) {
    // La saisie du chat garde sinon le clavier.
    await gm.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await target(gm, name);
  }
  const id = await useFromSheet(gm, BLADE, { actorName: attacker });
  await openChat(gm);
  return id;
}

const parry = (page: Page, id: string) => chatCard(page, id).locator('.cac-parry');
/** Dans la section des cibles : la défense physique de la cible et son icône. */
const defense = (page: Page, id: string, name: string) =>
  chatCard(page, id).locator('.target', { hasText: name }).locator('.result').first();

async function protect(page: Page, id: string, name: string, points?: number): Promise<void> {
  await parry(page, id).filter({ hasText: name }).first().click();
  const dialog = page.locator('.cac-parry-window');
  if (points) await dialog.locator('[name="points"]').fill(String(points));
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
}

const setDefense = (gm: Page, name: string, value: number) =>
  gm.evaluate(
    async ({ name, value }) => {
      await game.actors.getName(name).update({
        'system.defenses.phy.override': value,
        'system.defenses.phy.useOverride': true,
      });
    },
    { name, value },
  );

test('Tension Parry : l’attaque qui touchait de 1 ne touche plus ; rien après les dégâts', async ({
  gm,
  player,
}) => {
  await equip(gm.page, WORLD.character, {
    items: [talent('Tension Parry', 'tension-parry'), HARDEN],
  });
  await equip(gm.page, WORLD.adversary, { items: [WEAPON] });
  await fixDice(gm.page);
  // À portée de main du personnage.
  await gm.page.evaluate(
    ({ ally }) =>
      game.scenes.active.tokens.getName(ally).update({ x: 700, y: 600 }, { animate: false }),
    { ally: WORLD.ally },
  );
  await setDefense(gm.page, WORLD.character, 9);
  await setDefense(gm.page, WORLD.ally, 9);
  await settled(gm.page, player.page);

  const first = await strike(gm.page, WORLD.character);
  expect(await totalOf(gm.page, first)).toBe(10);
  await openChat(player.page);
  await expect(defense(gm.page, first, WORLD.character).locator('.success')).toHaveCount(1);
  await protect(player.page, first, WORLD.character);
  for (const { page } of [gm, player]) {
    await expect(defense(page, first, WORLD.character)).toContainText('11');
    await expect(defense(page, first, WORLD.character).locator('.success')).toHaveCount(0);
    await expect(parry(page, first)).toHaveCount(0);
  }
  await expect.poll(() => invested(gm.page)).toBe(INVESTED - 1);
  await expect.poll(() => made(gm.page)).toEqual([[WORLD.character, null]]);

  // Un allié à portée, avec 2 points.
  const second = await strike(gm.page, WORLD.ally);
  await openChat(player.page);
  await protect(player.page, second, WORLD.ally, 2);
  await expect(defense(gm.page, second, WORLD.ally)).toContainText('11');
  await expect.poll(() => invested(gm.page)).toBe(INVESTED - 3);

  // Les dégâts infligés : trop tard.
  const third = await strike(gm.page, WORLD.ally);
  await expect(parry(player.page, third)).toHaveCount(1);
  await applyDamage(gm.page, third, { graze: false, target: WORLD.ally });
  await expect(parry(player.page, third)).toHaveCount(0);
  await expect(parry(gm.page, third)).toHaveCount(0);
});

test('Tension Parry d’un adversaire : le joueur voit la défense, ni bouton, ni auteur, ni points', async ({
  gm,
  player,
}) => {
  await equip(gm.page, WORLD.adversary, {
    items: [talent('Tension Parry', 'tension-parry'), HARDEN],
  });
  await equip(gm.page, WORLD.character, { items: [WEAPON] });
  await settled(gm.page, player.page);
  await target(player.page, WORLD.adversary);
  const attack = await useFromSheet(player.page, BLADE);
  await openChat(player.page);
  await openChat(gm.page);
  await expect(parry(gm.page, attack)).toHaveCount(1);
  await expect(parry(player.page, attack)).toHaveCount(0);
  const before = await defense(player.page, attack, WORLD.adversary).textContent();
  await protect(gm.page, attack, WORLD.adversary);
  await expect(defense(player.page, attack, WORLD.adversary)).toContainText(
    String(Number.parseInt(before!) + 2),
  );
  await settled(gm.page, player.page);
  await expect(player.page.locator('#chat .chat-log .cac-infusion-card')).toHaveCount(0);
});

test('Rigged Weaponry : après les dégâts, « Infuser » seul ralentit la cible', async ({
  gm,
  player,
}) => {
  await equip(gm.page, WORLD.character, {
    actions: [RIGID],
    items: [talent('Rigged Weaponry', 'rigged-weaponry'), WEAPON],
  });
  await settled(gm.page, player.page);
  const binding = (id: string) => chatCard(player.page, id).locator('.cac-binding');

  await target(player.page, WORLD.adversary);
  const attack = await useFromSheet(player.page, BLADE);
  await openChat(player.page);
  await expect(binding(attack)).toHaveCount(0);
  await applyDamage(gm.page, attack, { graze: false });
  await binding(attack).locator('.cac-binding-infuse').click();
  const dialog = player.page.locator('.cac-binding-window');
  await dialog.locator('[name="cost"][value="focus"]').check();
  await dialog.locator('button[data-action="ok"]').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => made(gm.page)).toEqual([[WORLD.adversary, 1]]);
  await expect.poll(() => hasStatus(gm.page, WORLD.adversary, 'slowed')).toBe(true);
  expect(await invested(gm.page)).toBe(INVESTED - 1);

  // Une seconde touche ne propose pas de réinfuser.
  const again = await useFromSheet(player.page, BLADE);
  await applyDamage(gm.page, again, { graze: false });
  await expect(binding(again).locator('.cac-binding-infuse')).toBeVisible();
  await expect(binding(again).locator('.cac-binding-reinfuse')).toHaveCount(0);
});

/** L'action du livre qui durcit une défense, par l'empreinte de son identifiant (celle de la liste du socle). */
const HARDENED = 'adc2fb8c022d7caaebf58eaccd6c61f6a2b5cd7df3d46224e723d5b75b200fc7';

const tagged = { tag: '@handbook' };

/** Des objets du livre, par leur nom ou leur empreinte, donnés au personnage avec ces rangs ; rien de leur contenu n'est ici. */
const give = (gm: Page, names: readonly string[], surge: string, rank = 1) =>
  gm.evaluate(
    async ({ id, names, name, surge, rank, invested }) => {
      const { catalog } = game.modules.get(id).api;
      const actor = game.actors.getName(name);
      const packs = game.packs.filter(
        ({ metadata }: any) =>
          metadata.packageName === 'cosmere-rpg-stormlight-handbook' && metadata.type === 'Item',
      );
      for (const wanted of names) {
        let found: any = null;
        for (const pack of packs) {
          const index = await pack.getIndex({ fields: ['system.id'] });
          const entry = index.find(
            ({ type, system, name }: any) =>
              (type === 'power' && system?.id === wanted) ||
              (type === 'talent' && name === wanted) ||
              (wanted.length === 64 && !!system?.id && catalog.fingerprint(system.id) === wanted),
          );
          if (entry) found ??= await pack.getDocument(entry._id);
        }
        if (!found) throw new Error(`absent du Handbook : ${wanted}`);
        await actor.createEmbeddedDocuments('Item', [found.toObject()]);
      }
      await actor.update({
        [`system.skills.${surge}.rank`]: rank,
        'system.resources.inv': { value: invested, max: { override: invested, useOverride: true } },
      });
    },
    { id: SYSTEM, names, name: WORLD.character, surge, rank, invested: INVESTED },
  );

test('vrais talents : les identifiants attendus', tagged, async ({ gm }) => {
  await give(gm.page, ['Tension Parry', 'Rigged Weaponry'], 'tsn');
  const ids = await gm.page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .items.filter(({ type }: any) => type === 'talent')
        .map(({ system }: any) => system.id as string)
        .sort(),
    WORLD.character,
  );
  expect(ids).toEqual(['rigged-weaponry', 'tension-parry']);
});

test(
  'vrai pouvoir de Tension : Tension Parry durcit la défense',
  tagged,
  async ({ gm, player }) => {
    await give(gm.page, ['tsn', HARDENED, 'Tension Parry'], 'tsn');
    await equip(gm.page, WORLD.adversary, { items: [WEAPON] });
    await fixDice(gm.page);
    await setDefense(gm.page, WORLD.character, 9);
    await settled(gm.page, player.page);
    const attack = await strike(gm.page, WORLD.character);
    await openChat(player.page);
    await protect(player.page, attack, WORLD.character);
    await expect(defense(player.page, attack, WORLD.character)).toContainText('11');
    await expect(defense(player.page, attack, WORLD.character).locator('.success')).toHaveCount(0);
  },
);

test('vol de groupe : les deux cibles volent', tagged, async ({ gm, player }) => {
  await setAutomation(gm.page, 'manual', { 'infusion.place': 'auto' });
  await give(gm.page, ['grv', 'Group Flight'], 'grv', 2);
  await settled(gm.page, player.page);
  await target(player.page, WORLD.ally);
  // La seconde cible s'ajoute, comme avec Maj.
  await player.page.evaluate((name) => {
    canvas.tokens.placeables
      .find((token: any) => token.name === name)
      .setTarget(true, { releaseOthers: false });
  }, WORLD.character);
  await settled(player.page, gm.page);
  await use(player.page, FLIGHT, 1);
  await expect.poll(() => flying(gm.page, WORLD.ally)).toBe(25);
  await expect.poll(() => flying(gm.page, WORLD.character)).toBe(25);
});

test('vraie Regrowth : le bouton soigne', tagged, async ({ gm, player }) => {
  await setAutomation(gm.page, 'manual', { 'infusion.place': 'auto' });
  await give(gm.page, ['prg'], 'prg');
  await gm.page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.update({ 'system.resources.hea.max': { override: 60, useOverride: true } });
    await actor.update({ 'system.resources.hea.value': 5 });
  }, WORLD.ally);
  await settled(gm.page, player.page);
  await target(player.page, WORLD.ally);
  const action = await player.page.evaluate(
    ({ id, name }) => {
      const nested = (items: any[]): any[] =>
        items.flatMap((item) => [item, ...nested([...(item.items ?? [])])]);
      const { catalog } = game.modules.get(id).api;
      return nested([...game.actors.getName(name).items]).find(
        (item) => item.type === 'action' && catalog.find(item)?.infuses?.surge === 'prg',
      ).uuid as string;
    },
    { id: SYSTEM, name: WORLD.character },
  );
  await player.page.evaluate(
    ({ name, action }) =>
      void game.actors.getName(name).useItem((globalThis as any).fromUuidSync(action)),
    { name: WORLD.character, action },
  );
  const consume = player.page.locator('.item-consume');
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
  await expect.poll(() => made(gm.page)).toEqual([[WORLD.ally, 1]]);

  await startCombat(gm.page, [WORLD.character, WORLD.ally]);
  await rulesSettled(gm.page, player.page);
  await takeTurn(gm.page, WORLD.ally);
  await openChat(player.page);
  await player.page.locator('#chat .chat-log .cac-infusion-heal-run').click();
  await expect.poll(() => health(gm.page)).toBeGreaterThan(5);
});

test('réglage « Infusions » coupé : ni soin, ni bouton de protection', async ({ gm, player }) => {
  await equip(gm.page, WORLD.character, {
    items: [talent('Tension Parry', 'tension-parry'), HARDEN],
  });
  await equip(gm.page, WORLD.adversary, { items: [WEAPON] });
  await gm.page.evaluate((id) => game.settings.set(id, 'infusions', false), MODULE_ID);
  await settled(gm.page, player.page);
  const attack = await strike(gm.page, WORLD.character);
  await settled(gm.page, player.page);
  await openChat(player.page);
  await expect(chatCard(player.page, attack)).toBeVisible();
  await expect(parry(player.page, attack)).toHaveCount(0);
});

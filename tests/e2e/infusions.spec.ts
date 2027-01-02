// La carte d'une infusion (#166), par les gestes du joueur et du MJ : l'usage depuis la fiche, la fenêtre du choix,
// l'accord, l'annulation. Aucune action du livre n'infuse encore : celles-ci sont des actions d'essai.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { reload, settled, withoutGm } from './foundry';
import { openChat, target } from './gestures';
import {
  button,
  confirmCard,
  invested,
  made,
  places,
  use,
  validate,
  window,
  zone,
} from './infusing';
import { endInfusions, setAutomation } from './rules';
import { SYSTEM, WORLD } from './world';

const INVESTED = 5;
const BOOT = 'Botte ferrée';
const SPEAR = 'Lance d’essai';

const consumption = [
  {
    type: 'resource',
    resource: 'inv',
    value: { min: 1, max: 3, actual: 1 },
    matchDocument: {
      steps: [{ target: 'ancestor', documentType: 'Actor', matchBy: 'document-type' }],
    },
  },
];

const action = (name: string, id: string, into: string[], tested = false) => ({
  name,
  type: 'action',
  system: {
    id,
    activation: {
      type: tested ? 'skill_test' : 'utility',
      ...(tested && { skill: 'ath' }),
      cost: { type: 'act', value: 1 },
      consumption,
    },
  },
  flags: { [SYSTEM]: { action: { infuses: { surge: 'adh', into, upkeep: { every: 1 } } } } },
});

const TESTED = action('Coller avec test', 'e2e-coller-test', ['character', 'item'], true);
const PERSON = action('Alléger', 'e2e-alleger', ['character']);
const OBJECT = action('Coller un objet', 'e2e-coller-objet', ['item']);
const SELF = action('Voler avec test', 'e2e-voler', ['self'], true);

/** 5 d'investiture et les actions pour le personnage et l'adversaire ; un objet pour l'adversaire et l'allié. */
async function prepare(gm: Page, mode: 'manual' | 'auto', ...pages: Page[]): Promise<void> {
  await setAutomation(gm, 'manual', { 'infusion.place': mode });
  await gm.evaluate(
    async ({ authors, items, objects, invested }) => {
      for (const name of authors) {
        const actor = game.actors.getName(name);
        await actor.update({
          'system.resources.inv': {
            value: invested,
            max: { override: invested, useOverride: true },
          },
        });
        await actor.createEmbeddedDocuments('Item', items);
      }
      for (const [owner, name] of objects) {
        await game.actors.getName(owner).createEmbeddedDocuments('Item', [{ name, type: 'loot' }]);
      }
    },
    {
      authors: [WORLD.character, WORLD.adversary],
      items: [TESTED, PERSON, OBJECT, SELF],
      objects: [
        [WORLD.adversary, BOOT],
        [WORLD.ally, SPEAR],
      ] as const,
      invested: INVESTED,
    },
  );
  await settled(gm, ...pages);
}

/**
 * `first` et « Refuser » sur une ligne, à largeur égale, sans libellé coupé. Les libellés français sont mis à la main :
 * la langue du banc est l'anglais. `CAC_SHOT` garde une image de chaque.
 */
async function expectSideBySide(card: Locator, first: 'infuse' | 'confirm', name: string) {
  const pair = [button(card, first), button(card, 'refuse')];
  const french = { infuse: 'Infuser', confirm: 'Confirmer', refuse: 'Refuser' };
  for (const language of ['en', 'fr']) {
    if (language === 'fr') {
      for (const [index, key] of [first, 'refuse' as const].entries()) {
        await pair[index]!.evaluate((element, label) => {
          element.lastChild!.textContent = ` ${label}`;
        }, french[key]);
      }
    }
    const [left, right] = await Promise.all(pair.map(async (one) => (await one.boundingBox())!));
    expect(right!.y).toBeCloseTo(left!.y, 0);
    expect(right!.x).toBeGreaterThanOrEqual(left!.x + left!.width);
    expect(right!.width).toBeCloseTo(left!.width, 0);
    for (const one of pair) {
      expect(await one.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
    if (process.env.CAC_SHOT) {
      await card.screenshot({ path: `${process.env.CAC_SHOT}-${name}-${language}.png` });
    }
  }
}

test.afterEach(async ({ gm }) => endInfusions(gm.page));

test('manuel : l’objet nommé par le joueur, remplacé par le MJ, déplacé puis repris', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  await target(player.page, WORLD.adversary);
  const id = await use(player.page, TESTED.name, 3, { tested: true });
  await expect(button(zone(player.page, id), 'infuse')).toBeEnabled();
  await expect(button(zone(player.page, id), 'refuse')).toHaveCount(0);
  await openChat(gm.page);
  await expectSideBySide(zone(gm.page, id), 'infuse', 'carte-action');

  // La fenêtre propose la cible, sans son inventaire. Fermée, rien n'est posé et tout reste possible.
  await button(zone(player.page, id), 'infuse').click();
  await expect(window(player.page).locator('[name="person"] option:checked')).toHaveText(
    WORLD.adversary,
  );
  expect(await places(player.page)).toHaveLength(2);
  expect(await places(player.page)).not.toContain(BOOT);
  await expect(window(player.page).locator('[name="name"]')).toBeHidden();
  await window(player.page).locator('button[data-action="cancel"]').click();
  await expect(window(player.page)).toHaveCount(0);
  await settled(player.page, gm.page);
  expect(await made(gm.page)).toEqual([]);

  await reload(player.page);
  await openChat(player.page);
  await button(zone(player.page, id), 'infuse').click();
  await window(player.page).locator('[name="place"]').selectOption('named');
  await window(player.page).locator('[name="name"]').fill('Botte du garde');
  await validate(player.page);
  await expect(zone(player.page, id)).toContainText(`Botte du garde (${WORLD.adversary})`);
  await settled(player.page, gm.page);
  expect(await made(gm.page)).toEqual([]);

  // L'accord : après un rechargement, le MJ prend un vrai objet à la place.
  await reload(gm.page);
  await openChat(gm.page);
  await expect(confirmCard(gm.page)).toContainText('Botte du garde');
  await button(confirmCard(gm.page), 'choose').click();
  await expect(window(gm.page).locator('[name="name"]')).toHaveValue('Botte du garde');
  await window(gm.page).locator('[name="place"]').selectOption({ label: BOOT });
  await validate(gm.page);
  await expect.poll(() => made(gm.page)).toEqual([[BOOT, 3]]);
  expect(await invested(gm.page)).toBe(INVESTED - 3);
  await expect(zone(player.page, id)).toContainText(BOOT);
  await expect(button(zone(player.page, id), 'move')).toHaveCount(0);

  // Plus tard : un autre objet, points gardés. Puis l'auteur annule.
  await button(zone(gm.page, id), 'move').click();
  await window(gm.page).locator('[name="place"]').selectOption('named');
  await window(gm.page).locator('[name="name"]').fill('Ceinture');
  await validate(gm.page);
  await expect.poll(() => made(player.page)).toEqual([['Ceinture', 3]]);
  await expect(zone(player.page, id)).toContainText('Ceinture');
  await button(zone(player.page, id), 'undo').click();
  await expect.poll(() => made(player.page)).toEqual([]);
  await expect.poll(() => invested(player.page)).toBe(INVESTED);
  await expect(zone(player.page, id).locator('button')).toHaveCount(0);
});

test('manuel : sans choix à faire, l’accord est demandé tout de suite ; refusé, l’investiture revient', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  await target(player.page, WORLD.adversary);
  const id = await use(player.page, PERSON.name, 2);
  await expect.poll(() => invested(gm.page)).toBe(INVESTED - 2);
  await openChat(gm.page);
  await expect(button(confirmCard(gm.page), 'choose')).toHaveCount(0);
  await expectSideBySide(confirmCard(gm.page), 'confirm', 'carte-accord');
  await button(confirmCard(gm.page), 'refuse').click();
  await expect.poll(() => invested(player.page)).toBe(INVESTED);
  expect(await made(gm.page)).toEqual([]);
  await expect(zone(player.page, id).locator('button')).toHaveCount(0);
  await expect(confirmCard(gm.page).locator('button')).toHaveCount(0);
});

test('auto, sans test : le choix du joueur est posé sans clic du MJ', async ({ gm, player }) => {
  await prepare(gm.page, 'auto', player.page);
  await target(player.page, WORLD.adversary);
  const id = await use(player.page, OBJECT.name, 2);
  await button(zone(player.page, id), 'infuse').click();
  await window(player.page).locator('[name="name"]').fill('Botte du garde');
  await validate(player.page);
  await expect.poll(() => made(player.page)).toEqual([['Botte du garde', 2]]);
  await expect(button(zone(player.page, id), 'undo')).toBeEnabled();
  await settled(player.page, gm.page);
  await expect(confirmCard(gm.page)).toHaveCount(0);
});

test('auto, avec test : le MJ confirme quand même', async ({ gm, player }) => {
  await prepare(gm.page, 'auto', player.page);
  await target(player.page, WORLD.adversary);
  const id = await use(player.page, TESTED.name, 1, { tested: true });
  await button(zone(player.page, id), 'infuse').click();
  await validate(player.page);
  await openChat(gm.page);
  await expect(button(confirmCard(gm.page), 'confirm')).toBeEnabled();
  await settled(player.page, gm.page);
  expect(await made(gm.page)).toEqual([]);
  await button(confirmCard(gm.page), 'confirm').click();
  await expect.poll(() => made(player.page)).toEqual([[WORLD.adversary, 1]]);
});

test('sur soi : ni fenêtre ni accord, pas d’annulation', async ({ gm, player }) => {
  await prepare(gm.page, 'manual', player.page);
  const id = await use(player.page, SELF.name, 1, { tested: true });
  await button(zone(player.page, id), 'infuse').click();
  await expect.poll(() => made(player.page)).toEqual([[WORLD.character, null]]);
  await expect(window(player.page)).toHaveCount(0);
  await expect(zone(player.page, id)).toContainText(WORLD.character);
  await expect(zone(player.page, id).locator('button')).toHaveCount(0);
});

test('auteur adversaire : le joueur voit l’effet, ni l’auteur ni les points', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  await target(gm.page, WORLD.character);
  const id = await use(gm.page, PERSON.name, 2, { actor: WORLD.adversary });
  await expect.poll(() => made(gm.page, WORLD.adversary)).toEqual([[WORLD.character, 2]]);
  await expect(zone(gm.page, id)).toContainText('2');
  const seen = player.page.locator('#chat .chat-log li.chat-message', {
    has: player.page.locator('.cac-infusion-seen'),
  });
  await openChat(player.page);
  await expect(seen.first()).toContainText(PERSON.name);
  await expect(seen.first()).toContainText(WORLD.character);
  await expect(seen.first()).not.toContainText(WORLD.adversary);
  await expect(seen.first().locator('.cac-infusion-seen')).not.toContainText('2');
  await expect(zone(player.page, id)).toHaveCount(0);
});

test('sans MJ : sur son propre personnage, choisir un objet et refuser marchent', async ({
  gm,
  player,
}) => {
  await prepare(gm.page, 'manual', player.page);
  await withoutGm(gm.page, player.page, async () => {
    await target(player.page, WORLD.ally);
    const id = await use(player.page, TESTED.name, 2, { tested: true });
    await button(zone(player.page, id), 'infuse').click();
    await window(player.page).locator('[name="place"]').selectOption({ label: SPEAR });
    await validate(player.page);
    await expect.poll(() => made(player.page)).toEqual([[SPEAR, 2]]);
    await expect(zone(player.page, id)).toContainText(SPEAR);

    const other = await use(player.page, TESTED.name, 1, { tested: true });
    expect(await invested(player.page)).toBe(INVESTED - 3);
    await button(zone(player.page, other), 'refuse').click();
    await expect.poll(() => invested(player.page)).toBe(INVESTED - 2);
    await expect(zone(player.page, other).locator('button')).toHaveCount(0);
  });
});

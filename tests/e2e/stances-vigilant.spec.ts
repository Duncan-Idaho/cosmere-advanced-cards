// Vigilant (#38), par les gestes du joueur : posture et *Dodge* utilisés depuis la fiche, fenêtre de consommation du
// système, avec les talents et l'action des packs du système.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openSheet } from './gestures';
import { WORLD } from './world';

/** Flamestance et Vigilant Stance (`heroic-paths`), Dodge (`actions`). */
const ITEMS = [
  ['cosmere-rpg.heroic-paths', '9iwqXlfJWsySFuax'],
  ['cosmere-rpg.heroic-paths', '8mJC2HnsN3OQ2J20'],
  ['cosmere-rpg.actions', '6Vm9QIbIjDOeSCwq'],
] as const;

const prepare = (gm: Page) =>
  gm.evaluate(
    async ({ name, ids }) => {
      const items = [];
      for (const [pack, id] of ids) {
        items.push((await game.packs.get(pack).getDocument(id)).toObject());
      }
      const actor = game.actors.getName(name);
      await actor.createEmbeddedDocuments('Item', items);
      await actor.update({ 'system.resources.foc.value': 0 });
    },
    { name: WORLD.character, ids: ITEMS },
  );

/** Le focus, et le coût enregistré dans *Dodge*. */
const state = (page: Page) =>
  page.evaluate((name) => {
    const actor = game.actors.getName(name);
    const dodge = actor.items.find((item: any) => item.system.id === 'dodge');
    return {
      focus: actor.system.resources.foc.value as number,
      cost: dodge.toObject().system.activation.consumption[0].value.min as number,
      liveCost: dodge.system.activation.consumption[0].value.min as number,
    };
  }, WORLD.character);

const messages = (page: Page) =>
  page.evaluate(() => game.messages.contents.map((message: any) => message.content as string));

async function openActions(page: Page): Promise<Locator> {
  const sheet = await openSheet(page);
  await sheet.locator('nav [data-tab="actions"]').click();
  return sheet;
}

async function closeSheet(sheet: Locator): Promise<void> {
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
}

const clickUse = (page: Page, sheet: Locator, name: string) =>
  sheet
    .locator('app-actor-actions-list-entry li.item.usable', {
      has: page.locator('.name', { hasText: name }),
    })
    .locator('[data-action="use-item"]')
    .click();

async function takeStance(page: Page, name: string, mode: string): Promise<void> {
  const sheet = await openActions(page);
  await clickUse(page, sheet, name);
  await expect
    .poll(() =>
      page.evaluate(
        (actor) => game.actors.getName(actor).getFlag('cosmere-rpg', 'mode.stance') as string,
        WORLD.character,
      ),
    )
    .toBe(mode);
  await closeSheet(sheet);
}

test('Vigilant : Dodge à 0 focus, coût expliqué, puis changement de posture gratuit', async ({
  gm,
  player,
}) => {
  const page = player.page;
  const consume = page.locator('.item-consume');
  const note = consume.locator('.cac-cost-note');
  const free = async () =>
    (await messages(page)).filter((content: string) => /free|gratuit/.test(content)).length;
  await prepare(gm.page);
  await takeStance(page, 'Vigilant Stance', 'vigilant-stance');

  let sheet = await openActions(page);
  let count = (await messages(page)).length;
  await clickUse(page, sheet, 'Dodge');
  await expect(consume).toContainText('0');
  await expect(note).toHaveCount(1);
  // Pendant que la fenêtre est ouverte, l'objet garde son coût : rien à enregistrer.
  expect(await state(page)).toEqual({ focus: 0, cost: 1, liveCost: 1 });
  // Décochée puis recochée : la raison reste, une seule fois.
  await consume.locator('input[type="checkbox"]').click();
  await consume.locator('input[type="checkbox"]').click();
  await expect(consume.locator('input[type="checkbox"]')).toBeChecked();
  await expect(note).toHaveCount(1);
  await consume.locator('[data-action="continue"]').click();
  await expect.poll(async () => (await messages(page)).length).toBe(count + 1);
  expect(await state(page)).toEqual({ focus: 0, cost: 1, liveCost: 1 });
  await closeSheet(sheet);

  await takeStance(page, 'Flamestance', 'flamestance');
  await expect.poll(free).toBe(1);

  // Hors Vigilant : coût normal, refusé à 0 focus.
  sheet = await openActions(page);
  count = (await messages(page)).length;
  await clickUse(page, sheet, 'Dodge');
  await expect(consume).toContainText('1');
  await expect(note).toHaveCount(0);
  await consume.locator('[data-action="continue"]').click();
  await expect(consume).toHaveCount(0);
  await settled(page, gm.page);
  expect((await messages(page)).length).toBe(count);
  await closeSheet(sheet);
  await expect.poll(free).toBe(1);
});

// Répartition santé / focus (J2.3), par le geste du joueur : *Recover* depuis la fiche puis repos court,
// saisie dans la fenêtre sous le jet, application à l'acteur.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled } from './foundry';
import { openChat, openSheet, chatCard } from './gestures';
import { WORLD } from './world';

/** Santé et focus de départ : assez bas pour que tout le jet ait sa place en santé et en focus. */
const START = { hea: 1, foc: 0 };

const resources = (page: Page) =>
  page.evaluate((name) => {
    const { hea, foc } = game.actors.getName(name).system.resources;
    return { hea: hea.value, foc: foc.value, maxHea: hea.max.value, maxFoc: foc.max.value };
  }, WORLD.character);

/** Donne au personnage l'action *Recover* du système et le blesse. */
async function prepare(gm: Page): Promise<void> {
  await gm.evaluate(
    async ({ name, start }) => {
      const actor = game.actors.getName(name);
      const documents = await game.packs.get('cosmere-rpg.actions').getDocuments();
      const recover = documents.find((item: any) => item.system.id === 'recover');
      await actor.createEmbeddedDocuments('Item', [recover.toObject()]);
      await actor.update({
        'system.resources.hea.value': start.hea,
        'system.resources.foc.value': start.foc,
      });
    },
    { name: WORLD.character, start: START },
  );
}

/** Fait un geste sur la fiche, ferme celle-ci, et rend la carte du message arrivé, dans le journal. */
async function fromSheet(
  page: Page,
  gesture: (sheet: Awaited<ReturnType<typeof openSheet>>) => Promise<void>,
) {
  const before = await page.evaluate(() => game.messages.size as number);
  const sheet = await openSheet(page);
  await gesture(sheet);
  await expect.poll(() => page.evaluate(() => game.messages.size as number)).toBe(before + 1);
  const id = await page.evaluate(() => game.messages.contents.at(-1).id as string);
  await sheet.locator('[data-action="close"]').click();
  await expect(sheet).toHaveCount(0);
  await openChat(page);
  return {
    id,
    total: await page.evaluate((id) => game.messages.get(id).rolls[0].total as number, id),
    card: chatCard(page, id),
  };
}

test('un joueur répartit Recover puis un repos court entre santé et focus', async ({
  gm,
  player,
}) => {
  const { page } = player;
  await prepare(gm.page);
  await expect.poll(() => resources(page)).toMatchObject(START);
  const { maxHea, maxFoc } = await resources(page);

  await test.step('Recover', async () => {
    const { card, total } = await fromSheet(page, async (sheet) => {
      await sheet.locator('nav [data-tab="actions"]').click();
      await sheet
        .locator('li.item', { hasText: 'Recover' })
        .locator('[data-action="use-item"]:visible')
        .first()
        .click();
      await page.locator('.item-consume [data-action="continue"]').click();
    });
    const panel = card.locator('.cac-recovery');
    await expect(panel).toBeVisible();
    await expect(card.locator('.apply-buttons')).toHaveCount(0);
    // Le système n'a rien appliqué.
    expect(await resources(page)).toMatchObject(START);

    // Un point en focus, le reste en santé.
    await panel.locator('input[name="foc"]').fill('1');
    await panel.locator('input[name="foc"]').press('Tab');
    const hea = Math.min(total - 1, maxHea - START.hea);
    await expect(panel.locator('input[name="hea"]')).toHaveValue(String(hea));
    await panel.locator('button').click();

    const expected = { hea: START.hea + hea, foc: START.foc + 1 };
    await expect.poll(() => resources(page)).toMatchObject(expected);
    await expect(panel).toContainText(`${hea}`);
    await expect(panel.locator('button, input')).toHaveCount(0);
    // Le MJ voit ce qui a été appliqué, sans fenêtre ni bouton de soin.
    await openChat(gm.page);
    const gmCard = gm.page.locator(`#chat .chat-log .message:has(.cac-recovery)`).first();
    await expect(gmCard.locator('.cac-recovery')).toBeVisible();
    await expect(gmCard.locator('.cac-recovery input, .apply-buttons')).toHaveCount(0);
  });

  await test.step('repos court', async () => {
    await gm.page.evaluate(
      async ({ name, start }) => {
        await game.actors.getName(name).update({
          'system.resources.hea.value': start.hea,
          'system.resources.foc.value': start.foc,
        });
      },
      { name: WORLD.character, start: START },
    );
    await expect.poll(() => resources(page)).toMatchObject(START);

    const { card, total } = await fromSheet(page, async (sheet) => {
      await sheet.locator('[data-action="short-rest"]').click();
      await page.locator('dialog button[data-action="continue"]').click();
    });
    const panel = card.locator('.cac-recovery');
    await expect(panel).toBeVisible();
    expect(await resources(page)).toMatchObject(START);

    // Tout en focus, jusqu'à son maximum ; le reste en santé.
    await panel.locator('input[name="foc"]').fill('20');
    await panel.locator('input[name="foc"]').press('Tab');
    const foc = Math.min(total, maxFoc - START.foc);
    const hea = Math.min(total - foc, maxHea - START.hea);
    await expect(panel.locator('input[name="foc"]')).toHaveValue(String(foc));
    await expect(panel.locator('input[name="hea"]')).toHaveValue(String(hea));
    await panel.locator('button').click();

    await expect
      .poll(() => resources(page))
      .toMatchObject({ hea: START.hea + hea, foc: START.foc + foc });
    await expect(panel.locator('button, input')).toHaveCount(0);
  });
});

/** Une action rangée dans un objet d'un paquet : Foundry ne la lit pas de façon synchrone (#148). */
const NESTED = 'Compendium.cosmere-rpg.actions.Item.cacOuter0000000.Item.cacInner0000000';

test('une carte dont l’objet est imbriqué dans un paquet s’affiche sans erreur', async ({
  gm,
  player,
}) => {
  // La carte d'une attaque avec sa cible : les postures la lisent aussi, chez qui l'écrit.
  const id = await player.page.evaluate(
    async ({ name, item }) => {
      const actor = game.actors.getName(name);
      const roll = await new (window as any).Roll('1d20').evaluate();
      const message = await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        rolls: [roll],
        flags: {
          'cosmere-rpg': {
            message: {
              type: 'action',
              item,
              targets: [{ uuid: actor.uuid, name, def: { phy: 10, cog: 10, spi: 10 } }],
            },
          },
        },
      });
      return message.id as string;
    },
    { name: WORLD.character, item: NESTED },
  );
  for (const { page } of [player, gm]) {
    await openChat(page);
    await expect(chatCard(page, id)).toBeVisible();
  }
  // Les erreurs de console du module sont contrôlées après l'essai.
  await settled(player.page, gm.page);
});

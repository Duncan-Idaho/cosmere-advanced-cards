// Le réglage des cibles du système (#134), par le geste du joueur : choisi et enregistré dans la fenêtre des réglages
// (Cosmere 3.2.0 l'y range en texte, 3.2.1 en mot), puis les boutons de soin et de focus de la carte visent les jetons choisis.
import { expect, test } from './fixtures';
import { reload } from './foundry';
import { openChat, openSidebarTab, target, tokenPoint, useFromSheet, chatCard } from './gestures';
import { SYSTEM, WORLD } from './world';

const RANK = 2;

test('réglages enregistrés : soin et focus visent les jetons ciblés', async ({ gm, player }) => {
  const resources = (name: string) =>
    gm.page.evaluate((name) => {
      const { hea, foc } = game.actors.getName(name).system.resources;
      return { health: hea.value as number, focus: foc.value as number };
    }, name);

  await gm.page.evaluate(
    async ({ names, rank }) => {
      await game.actors.getName(names.character).update({
        'system.skills.med.rank': rank,
        'system.resources.foc.value': 4,
        'system.resources.hea.value': 1,
      });
      await game.actors.getName(names.ally).update({
        'system.resources.foc.value': 4,
        'system.resources.hea.value': 1,
      });
    },
    { names: WORLD, rank: RANK },
  );
  await player.page.evaluate(
    async ({ pack, name }) => {
      const document = await game.packs.get(pack).getDocument('cesTreatMedicine');
      await game.actors.getName(name).createEmbeddedDocuments('Item', [document.toObject()]);
    },
    { pack: `${SYSTEM}.actions`, name: WORLD.character },
  );

  try {
    // « Ciblés », dans la fenêtre des réglages.
    await openSidebarTab(player.page, 'settings');
    await player.page.locator('#settings button[data-app="configure"]').click();
    const config = player.page.locator('#settings-config');
    await config.locator('nav [data-tab="system"]').click();
    // La valeur de ce choix dépend de la version du système : un nombre jusqu'à 3.2.0, un mot ensuite.
    const select = config.locator('select[name="cosmere-rpg.applyButtonsTo"]');
    const targetedOnly = await select.locator('option').nth(1).getAttribute('value');
    await select.selectOption(targetedOnly);
    await config.locator('button[type="submit"]').click();
    // Le système demande un rechargement : refusé ici, fait ensuite par `reload`.
    await player.page.locator('dialog [data-action="no"]').click();
    await reload(player.page);

    // Le soignant ciblé, l'allié sélectionné : seul le ciblé doit être visé.
    await target(player.page, WORLD.character);
    const messageId = await useFromSheet(player.page, 'Treat (Medicine)', { temporaryMod: 20 });
    const { x, y } = await tokenPoint(player.page, WORLD.ally);
    await player.page.mouse.move(x, y, { steps: 5 });
    await player.page.mouse.click(x, y);
    await expect
      .poll(() => player.page.evaluate(() => canvas.tokens.controlled.map((t: any) => t.name)))
      .toEqual([WORLD.ally]);

    await openChat(player.page);
    const card = chatCard(player.page, messageId);
    await card.locator('button.cac-heal').click();
    await expect.poll(async () => (await resources(WORLD.character)).health).toBe(1 + RANK);

    // Le soin a coûté 2 focus ; le bouton −1 en retire un troisième au ciblé.
    await card.locator('[data-cac-focus="-1"]').click();
    await expect.poll(async () => (await resources(WORLD.character)).focus).toBe(1);

    expect(await resources(WORLD.ally)).toEqual({ health: 1, focus: 4 });
  } finally {
    // Réglage du poste du joueur : la remise à zéro du banc ne le couvre pas.
    await player.page.evaluate(() => {
      const { default: value } = game.settings.settings.get('cosmere-rpg.applyButtonsTo');
      return game.settings.set('cosmere-rpg', 'applyButtonsTo', value);
    });
  }
});

// Bouton *Afflicted* des cartes de pouvoir (#126) : des actions écrites pour l'essai, puis les clics du joueur et du MJ
// sur le bouton de la carte. L'usage de l'action passe par l'API : le geste essayé est celui du bouton.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settled, withoutGm } from './foundry';
import { openChat, chatCard } from './gestures';
import { MODULE_ID, WORLD } from './world';

interface Power {
  text: string;
  /** Avec jet d'attaque : un test et des dégâts de touche de 1d10. */
  attack?: boolean;
}

/** Crée l'action sur l'acteur, vise les jetons, l'utilise en MJ ; rend l'identifiant de la carte. */
async function use(
  gm: Page,
  owner: string,
  { text, attack = false }: Power,
  targets: string[] = [],
): Promise<string> {
  const before = await gm.evaluate(() => game.messages.size as number);
  await gm.evaluate(
    async ({ owner, text, attack, targets }) => {
      const actor = game.actors.getName(owner);
      const [item] = await actor.createEmbeddedDocuments('Item', [
        {
          name: 'Pouvoir d’essai',
          type: 'action',
          system: {
            description: { value: `<p>${text}</p>` },
            activation: { type: attack ? 'skill_test' : 'utility' },
            ...(attack && {
              skillTest: { skill: 'lwp', attribute: 'default' },
              damage: { formula: '1d10', type: 'keen', skill: 'lwp' },
            }),
          },
        },
      ]);
      const set = game.user.targets as unknown as Set<object>;
      set.clear();
      for (const target of targets) set.add({ actor: game.actors.getName(target) });
      const scene = game.scenes.active;
      await actor.useItem(item, {
        configurable: false,
        shouldConsume: false,
        speaker: { scene: scene.id, token: scene.tokens.getName(owner).id, alias: owner },
      });
      set.clear();
    },
    { owner, text, attack, targets },
  );
  await expect.poll(() => gm.evaluate(() => game.messages.size as number)).toBeGreaterThan(before);
  return gm.evaluate((index) => game.messages.contents[index].id as string, before);
}

const card = (page: Page, id: string) => chatCard(page, id);
const buttons = (page: Page, id: string) => card(page, id).locator('button.cac-afflict');

const effects = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      game.actors
        .getName(name)
        .effects.filter((effect: any) => effect.statuses.has('afflicted'))
        .map((effect: any) => effect.name as string)
        .sort() as string[],
    name,
  );

/** Vise les jetons comme à la touche T, plusieurs à la fois. */
const aim = (page: Page, names: string[]) =>
  page.evaluate((names) => {
    for (const token of canvas.tokens.placeables) {
      token.setTarget(names.includes(token.name), { releaseOthers: false });
    }
  }, names);

const setDefense = (gm: Page, name: string, value: number, defense: 'phy' | 'spi' = 'phy') =>
  gm.evaluate(
    async ({ name, value, defense }) => {
      await game.actors.getName(name).update({
        [`system.defenses.${defense}.override`]: value,
        [`system.defenses.${defense}.useOverride`]: true,
      });
    },
    { name, value, defense },
  );

const setFocus = (gm: Page, name: string, value: number) =>
  gm.evaluate(
    async ({ name, value }) => {
      await game.actors.getName(name).update({ 'system.resources.foc.value': value });
    },
    { name, value },
  );

const focus = (page: Page, name: string) =>
  page.evaluate((name) => game.actors.getName(name).system.resources.foc.value as number, name);

const HIT = 'On a hit, the target becomes <strong>Afflicted</strong> [[damage 1d4 Vital average]].';

test('attaque : la touche pose le montant de l’état, une éraflure ne pose rien', async ({ gm }) => {
  await openChat(gm.page);
  await setDefense(gm.page, WORLD.ally, 40);
  const missed = await use(gm.page, WORLD.character, { text: HIT, attack: true }, [WORLD.ally]);
  await expect(buttons(gm.page, missed)).toHaveText(['Afflicted [1d4 vital]']);
  await expect(buttons(gm.page, missed)).toBeDisabled();

  // Deux cibles, une seule touchée.
  await setDefense(gm.page, WORLD.adversary, 0);
  const hit = await use(gm.page, WORLD.character, { text: HIT, attack: true }, [
    WORLD.ally,
    WORLD.adversary,
  ]);
  await buttons(gm.page, hit).click();
  await expect.poll(() => effects(gm.page, WORLD.adversary)).toEqual(['Afflicted [1d4 vital]']);
  await settled(gm.page);
  expect(await effects(gm.page, WORLD.ally)).toEqual([]);
});

test('la défense visée finit un paragraphe, une autre est citée plus loin (#132)', async ({
  gm,
}) => {
  await openChat(gm.page);
  await setDefense(gm.page, WORLD.adversary, 40);
  await setDefense(gm.page, WORLD.adversary, 0, 'spi');
  const text =
    `${HIT} Attack their physical defense</p>` +
    '<p>Escaping is a test against your spiritual defense.';
  const id = await use(gm.page, WORLD.character, { text, attack: true }, [WORLD.adversary]);
  await expect(buttons(gm.page, id)).toHaveText(['Afflicted [1d4 vital]']);
  await expect(buttons(gm.page, id)).toBeDisabled();
});

test('sans jet : les jetons visés au clic, chacun son effet ; rangs calculés', async ({ gm }) => {
  await openChat(gm.page);
  await gm.page.evaluate(async (name) => {
    await game.actors.getName(name).update({ 'system.skills.sur.rank': 2 });
  }, WORLD.character);
  const id = await use(gm.page, WORLD.character, {
    text: 'Each enemy becomes Afflicted [vital damage equal to 3 + your ranks in Survival].',
  });
  await expect(buttons(gm.page, id)).toHaveText(['Afflicted [5 vital]']);

  // Personne de visé : un rappel, rien.
  await buttons(gm.page, id).click();
  await expect(gm.page.locator('#notifications')).toContainText(/Target a token|Ciblez/);

  await aim(gm.page, [WORLD.adversary, WORLD.ally]);
  await buttons(gm.page, id).click();
  await expect.poll(() => effects(gm.page, WORLD.adversary)).toEqual(['Afflicted [5 vital]']);
  await expect.poll(() => effects(gm.page, WORLD.ally)).toEqual(['Afflicted [5 vital]']);
});

// Les surges viennent du Handbook. Le texte est écrit pour l'essai.
test('modificateur d’un surge calculé sur le lanceur', { tag: '@handbook' }, async ({ gm }) => {
  await openChat(gm.page);
  const mod = await gm.page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.update({ 'system.skills.dvs.rank': 1 });
    return actor.system.skills.dvs.mod.value as number;
  }, WORLD.character);
  const id = await use(gm.page, WORLD.character, {
    text:
      'The target becomes <strong>Afflicted</strong>, and burns. ' +
      'The fire deals energy damage equal to your <strong>Division</strong> modifier.',
  });
  await expect(buttons(gm.page, id)).toHaveText([`Afflicted [${mod} energy]`]);
  await aim(gm.page, [WORLD.adversary]);
  await buttons(gm.page, id).click();
  await expect.poll(() => effects(gm.page, WORLD.adversary)).toEqual([`Afflicted [${mod} energy]`]);
});

test('montant sans type : la saisie propose ce que le socle a lu', async ({ gm }) => {
  const mod = await gm.page.evaluate(async (name) => {
    const actor = game.actors.getName(name);
    await actor.update({ 'system.skills.sur.rank': 1 });
    return actor.system.skills.sur.mod.value as number;
  }, WORLD.character);
  await openChat(gm.page);
  const id = await use(gm.page, WORLD.character, {
    text: 'The target becomes Afflicted and takes damage equal to your Survival modifier.',
  });
  await aim(gm.page, [WORLD.adversary]);
  const dialog = gm.page.locator('.application.dialog:has(.cac-ask-afflicted)');
  await buttons(gm.page, id).click();
  await expect(dialog.locator('input[name="formula"]')).toHaveValue(String(mod));
  await expect(dialog.locator('select[name="damageType"]')).toHaveValue('vital');
  await dialog.locator('[data-action="cancel"]').click();
  await expect(dialog).toHaveCount(0);
});

test('type absent : demandé, *vital* proposé ; annuler ne pose rien', async ({ gm }) => {
  await openChat(gm.page);
  const id = await use(gm.page, WORLD.character, {
    text: 'The target becomes Afflicted [ [[/r 1d8]] ].',
  });
  await aim(gm.page, [WORLD.adversary]);
  const dialog = gm.page.locator('.application.dialog:has(.cac-ask-afflicted)');

  await buttons(gm.page, id).click();
  await expect(dialog.locator('select[name="damageType"]')).toHaveValue('vital');
  await expect(dialog.locator('input[name="formula"]')).toHaveValue('1d8');
  await dialog.locator('[data-action="cancel"]').click();
  await expect(dialog).toHaveCount(0);
  await settled(gm.page);
  expect(await effects(gm.page, WORLD.adversary)).toEqual([]);

  await buttons(gm.page, id).click();
  await dialog.locator('select[name="damageType"]').selectOption('energy');
  await dialog.locator('[data-action="add"]').click();
  await expect.poll(() => effects(gm.page, WORLD.adversary)).toEqual(['Afflicted [1d8 energy]']);
});

test('joueur, adversaire qu’il ne possède pas : 1 focus débité, puis bouton grisé', async ({
  gm,
  player,
}) => {
  await openChat(gm.page);
  await openChat(player.page);
  await setFocus(gm.page, WORLD.character, 1);
  const id = await use(gm.page, WORLD.character, {
    text: 'You can spend 1 focus to make the target Afflicted [1d4 vital].',
  });
  await expect(buttons(player.page, id)).toHaveText([/Afflicted \[1d4 vital\] · 1 focus/]);
  await aim(player.page, [WORLD.adversary]);
  await buttons(player.page, id).click();
  await expect.poll(() => effects(gm.page, WORLD.adversary)).toEqual(['Afflicted [1d4 vital]']);
  await expect.poll(() => focus(gm.page, WORLD.character)).toBe(0);
  await expect(buttons(player.page, id)).toBeDisabled();
  await expect(buttons(gm.page, id)).toBeDisabled();

  // Le focus revenu, le bouton aussi.
  await setFocus(gm.page, WORLD.character, 2);
  await expect(buttons(player.page, id)).toBeEnabled();
});

test('sans MJ connecté : posé sur ses personnages, les autres laissés et non payés', async ({
  gm,
  player,
}) => {
  await setFocus(gm.page, WORLD.character, 3);
  const id = await use(gm.page, WORLD.character, {
    text: 'You can spend 1 focus per target to make each enemy Afflicted [1d4 vital].',
  });
  await openChat(player.page);
  await expect(buttons(player.page, id)).toBeEnabled();
  await withoutGm(gm.page, player.page, async () => {
    await aim(player.page, [WORLD.adversary, WORLD.ally]);
    await buttons(player.page, id).click();
    await expect.poll(() => effects(player.page, WORLD.ally)).toEqual(['Afflicted [1d4 vital]']);
    await expect.poll(() => focus(player.page, WORLD.character)).toBe(2);
    expect(await effects(player.page, WORLD.adversary)).toEqual([]);
  });
});

test('aucun bouton : texte qui retire ou ignore, joueur sur la carte d’un adversaire, réglage coupé', async ({
  gm,
  player,
}) => {
  await openChat(gm.page);
  await openChat(player.page);
  for (const text of [
    'You remove the Afflicted [1d4 vital] condition from an ally.',
    'You ignore Afflicted [1d4 vital].',
    'It deals [1d8 keen] damage to an Afflicted target.',
  ]) {
    const id = await use(gm.page, WORLD.character, { text });
    await expect(card(gm.page, id)).toBeVisible();
    await expect(buttons(gm.page, id)).toHaveCount(0);
  }

  const theirs = await use(gm.page, WORLD.adversary, {
    text: 'The target becomes Afflicted [1d4 vital].',
  });
  await expect(buttons(gm.page, theirs)).toHaveCount(1);
  await expect(card(player.page, theirs)).toBeVisible();
  await expect(buttons(player.page, theirs)).toHaveCount(0);

  await gm.page.evaluate((id) => game.settings.set(id, 'afflictedButton', false), MODULE_ID);
  const off = await use(gm.page, WORLD.character, {
    text: 'The target becomes Afflicted [1d4 vital].',
  });
  await expect(card(gm.page, off)).toBeVisible();
  await expect(buttons(gm.page, off)).toHaveCount(0);
});

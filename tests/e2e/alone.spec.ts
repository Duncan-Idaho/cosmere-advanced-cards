// Notre module et le socle seuls, sans le module du banc, comme chez l'utilisateur : `repos.mjs` remplace `Hooks.on` et
// peut masquer une erreur de démarrage.
import { expect, test } from './fixtures';
import { activate, setModules } from './modules';
import { MODULE_ID, SYSTEM } from './world';

test('sans le module du banc, le module démarre en entier', async ({ gm }) => {
  const { page } = gm;
  try {
    await activate([page], [MODULE_ID, SYSTEM]);
    const state = await page.evaluate(
      ({ id, system }) => ({
        requires: [...game.modules.get(id).relationships.requires].map((one: any) => one.id),
        ces: game.modules.get(system).api?.version as string,
        api: Object.keys(game.modules.get(id).api ?? {}).sort(),
        // Le premier et le dernier réglage inscrits : aucune fonction n'a arrêté les suivantes.
        settings: ['expandTargets', 'ruleCards', 'regainConsciousness'].filter((key) =>
          game.settings.settings.has(`${id}.${key}`),
        ),
      }),
      { id: MODULE_ID, system: SYSTEM },
    );
    expect(state).toEqual({
      requires: [SYSTEM],
      ces: expect.stringMatching(/^\d+\.\d+\.\d+/) as unknown as string,
      api: ['addCostRule', 'addRollSource'],
      settings: ['expandTargets', 'ruleCards', 'regainConsciousness'],
    });
  } finally {
    await setModules([page], []);
  }
});

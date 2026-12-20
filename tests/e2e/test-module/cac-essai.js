/* global Hooks, game */
// Un autre module, vu de Cosmere Advanced Cards : une source de jet et une règle de coût par l'API, une source par
// le hook. Elles ne touchent que la Strike de l'arme d'essai.
const WEAPON = 'e2e-knife';
const isStrike = (item) => !!item?.isStrikeAction && item.parent?.system?.id === WEAPON;

Hooks.once('setup', () => {
  const { api } = game.modules.get('cosmere-advanced-cards');

  api.addRollSource('cac-essai', ({ item }) =>
    isStrike(item) ? [{ name: 'Essai', mode: 'advantage' }] : [],
  );

  api.addCostRule('cac-essai', (item, _actor, consumption) => {
    if (!isStrike(item)) return null;
    const field = item.system.schema.getField('activation.consumption').element;
    const Model = field.constructor.getModelForType('resource');
    const entry = new Model(
      {
        type: 'resource',
        resource: 'foc',
        value: { min: 0, max: 1 },
        matchDocument: { steps: [{ target: 'parent' }, { target: 'parent' }] },
      },
      { parent: item.system },
    );
    return {
      consumption: [...consumption, entry],
      reason: 'Essai : 1 focus',
      preset: { index: consumption.length, amount: 1 },
    };
  });
});

Hooks.on('cosmere-advanced-cards.collectRollSources', ({ item }, sources) => {
  if (isStrike(item)) sources.push({ name: 'Crochet', message: '{name} : vu par le hook' });
});

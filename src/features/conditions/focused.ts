/**
 * *Focused* (#69) : une action qui coûte du focus en coûte 1 de moins. La règle passe après les autres : elle réduit
 * aussi un coût qu'elles ajoutent (main secondaire) et se cumule avec Vigilant.
 */
import { MODULE_ID } from '../../constants';
import type { CostRule } from '../../focus-cost';
import { nameOf } from './rolls';
import { hasCondition, type ConditionActor } from './state';

const reduce = (amount: number) => Math.max(0, amount - 1);

export const focusedCost: CostRule = (_item, actor, consumption, applied) => {
  if (!hasCondition(actor as unknown as ConditionActor, 'focused')) return null;

  // Un maximum de -1 veut dire « sans limite ».
  const index = consumption.findIndex(
    ({ type, resource, value }) =>
      type === 'resource' && resource === 'foc' && (value.min > 0 || value.max !== 0),
  );
  if (index < 0) return null;

  const entry = consumption[index]!;
  const { min, max } = entry.value;
  const reduced = [...consumption];
  reduced[index] = entry.clone({ value: { min: reduce(min), max: max < 0 ? max : reduce(max) } });

  // Montant proposé par une règle précédente : réduit lui aussi. Sinon, un montant libre reste au joueur.
  const proposed = [...applied].reverse().find(({ preset }) => preset?.index === index)
    ?.preset?.amount;
  const choice = proposed === undefined && min !== max;
  return {
    consumption: reduced,
    reason: game.i18n!.format(
      `${MODULE_ID}.conditions.focused.${choice ? 'reasonChoice' : 'reason'}`,
      { name: actor.name ?? '', condition: nameOf('focused') },
    ),
    preset: proposed === undefined ? undefined : { index, amount: reduce(proposed) },
  };
};

/** Ce que la posture de l'acteur apporte à un jet (#37). */
import type { RollContext, RollSource } from '../../roll-sources';
import { grantsAdvantage, lowerOpportunity, widensOpportunity } from './roll-rules';
import { currentStance, MODALITY } from './stance';

export function stanceSources(context: RollContext): RollSource[] {
  const { actor, skill, isAttack, opportunity } = context;
  const stance = currentStance(actor);
  if (!stance) return [];

  const advantage = grantsAdvantage(stance, skill);
  const widened = widensOpportunity(stance, skill, isAttack);
  if (!advantage && !widened) return [];

  const talent = [...actor.items].find(
    (item) => item.system.id === stance && item.system.modality === MODALITY,
  );
  return [
    {
      name: talent?.name ?? stance,
      mode: advantage ? 'advantage' : undefined,
      opportunity: widened ? lowerOpportunity(opportunity) : undefined,
    },
  ];
}

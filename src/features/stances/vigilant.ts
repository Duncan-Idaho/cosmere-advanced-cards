/**
 * Vigilant (#38) : *Dodge* et *Reactive Strike* coûtent 1 focus de moins, et quitter Vigilant pour une autre posture est
 * signalé comme gratuit. Le décompte de l'action dans Advanced Encounters n'est pas ici.
 */
import { MODULE_ID } from '../../constants';
import type { Consumption, ConsumingItem, CostActor, CostChange } from '../../focus-cost';
import { logFeatureError } from '../log';
import { currentStance, MODALITY, STANCES, type StanceActor } from './stance';

const VIGILANT = 'vigilant-stance';
const REDUCED = ['dodge', 'reactive_strike'];
const LEFT_VIGILANT = 'cacLeftVigilant';

/** Règle de coût (`focus-cost.ts`) : la première dépense de focus de l'action, d'un point de moins. */
export function vigilantCost(
  item: ConsumingItem,
  actor: CostActor,
  consumption: Consumption[],
): CostChange | null {
  const { id } = item.system;
  if (!id || !REDUCED.includes(id)) return null;
  if (currentStance(actor as CostActor & Pick<StanceActor, 'getMode'>) !== VIGILANT) return null;

  const index = consumption.findIndex(
    (entry) => entry.type === 'resource' && entry.resource === 'foc' && entry.value.min > 0,
  );
  if (index < 0) return null;

  const reduced = [...consumption];
  const entry = consumption[index]!;
  const { min, max } = entry.value;
  // Un maximum de -1 veut dire « sans limite ».
  reduced[index] = entry.clone({ value: { min: min - 1, max: max < 0 ? max : max - 1 } });
  return {
    consumption: reduced,
    reason: game.i18n!.format(`${MODULE_ID}.stances.vigilant.reason`, { name: actor.name ?? '' }),
  };
}

interface ModeChanges {
  flags?: { 'cosmere-rpg'?: { mode?: Record<string, unknown> } };
}

/** Au `preUpdateActor`, tant que l'ancienne posture est lisible : marque l'abandon de Vigilant pour une autre. */
export function markLeavingVigilant(
  actor: Pick<StanceActor, 'getMode'>,
  changes: ModeChanges,
  options: Record<string, unknown>,
): void {
  const next = changes.flags?.['cosmere-rpg']?.mode?.[MODALITY];
  if (next === VIGILANT || !STANCES.some((stance) => stance === next)) return;
  if (currentStance(actor) === VIGILANT) options[LEFT_VIGILANT] = true;
}

/** Au `updateActor`, chez le seul client qui a changé la posture. */
export function announceFreeChange(
  actor: { name: string | null },
  options: Record<string, unknown>,
  userId: string,
): void {
  if (!options[LEFT_VIGILANT] || userId !== game.user!.id) return;
  const text = game.i18n!.format(`${MODULE_ID}.stances.vigilant.freeChange`, {
    name: foundry.utils.escapeHTML(actor.name ?? ''),
  });
  ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: actor as never }),
    content: `<p>${text}</p>`,
  }).catch((error: unknown) => logFeatureError('stances', error));
}

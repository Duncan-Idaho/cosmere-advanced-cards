/**
 * Vigilant (#38) : quitter Vigilant pour une autre posture est signalé comme gratuit. Son décompte à 0 dans Advanced
 * Encounters : `encounters.ts` ; ses coûts en focus réduits : le socle.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { currentStance, END_STANCE, MODALITY } from './stance';

const VIGILANT = 'vigilant-stance';
const LEFT_VIGILANT = 'cacLeftVigilant';

interface ModeChanges {
  flags?: { 'cosmere-rpg'?: { mode?: Record<string, unknown> } };
}

/** Au `preUpdateActor`, tant que l'ancienne posture est lisible : marque l'abandon de Vigilant pour une autre. */
export function markLeavingVigilant(
  actor: { uuid: string },
  changes: ModeChanges,
  options: Record<string, unknown>,
): void {
  const next = changes.flags?.['cosmere-rpg']?.mode?.[MODALITY];
  if (typeof next !== 'string' || !next || next === VIGILANT || next === END_STANCE) return;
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

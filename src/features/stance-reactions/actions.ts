/** Ce que font les boutons : toujours à la demande, jamais d'usage automatique. */
import { MODULE_ID } from '../../constants';
import { reactionAvailable, spendReaction } from './encounters';
import type { ReactionActor, ReactionMessage } from './system';

/** `system.id` de *Reactive Strike* : pack du système, et forme à tirets du contenu payant. */
const REACTIVE_STRIKE = ['reactive_strike', 'reactive-strike'];
/** Focus que perd l'attaquant quand le test de Vine réussit. */
const FOCUS_LOSS = '1d4';
export const VINE_FLAG = 'vine';

export interface VineTest {
  attacker: string;
  defense: number;
  applied?: boolean;
}

const text = (key: string, data?: Record<string, string>) =>
  data
    ? game.i18n!.format(`${MODULE_ID}.stanceReactions.${key}`, data)
    : game.i18n!.localize(`${MODULE_ID}.stanceReactions.${key}`);
const warn = (key: string, data?: Record<string, string>) =>
  void ui.notifications!.warn(text(`warnings.${key}`, data));

/** Cible le jeton de l'attaquant, comme à la touche T, pour que la carte produite le désigne. */
function targetAttacker(message: ReactionMessage): void {
  const { scene, token } = message.speaker;
  if (!token || canvas?.scene?.id !== scene) return;
  const placeable = canvas?.tokens?.get(token) as unknown as
    { setTarget(targeted: boolean, options: object): void } | undefined;
  placeable?.setTarget(true, { releaseOthers: true });
}

export async function reactiveStrike(message: ReactionMessage, actor: ReactionActor) {
  const item = [...actor.items].find(
    (item) => item.type === 'action' && REACTIVE_STRIKE.includes(item.system.id ?? ''),
  );
  if (!item) return warn('noReactiveStrike', { name: actor.name });
  targetAttacker(message);
  // Advanced Encounters contrôle et décompte la réaction à l'usage de l'action.
  await actor.useItem(item);
}

export async function vineTest(message: ReactionMessage, actor: ReactionActor) {
  const attacker = message.actorSource;
  if (!attacker) return;
  if (!reactionAvailable(actor)) return warn('noReaction', { name: actor.name });
  targetAttacker(message);
  const vine: VineTest = {
    attacker: attacker.uuid,
    defense: attacker.system.defenses.cog.value,
  };
  const roll = await actor.rollSkill('ath', {
    messageData: { flags: { [MODULE_ID]: { [VINE_FLAG]: vine } } },
  });
  // Dialogue de jet fermé : la réaction n'est pas prise.
  if (roll) await spendReaction(actor, text('vineName'));
}

export async function loseFocus(
  message: ReactionMessage,
  test: VineTest,
  attacker: ReactionActor,
): Promise<void> {
  if (!attacker.isOwner) return warn('notOwner', { name: attacker.name });
  const roll = await new Roll(FOCUS_LOSS).evaluate();
  const value = Math.max(attacker.system.resources.foc.value - roll.total!, 0);
  await attacker.update({ 'system.resources.foc.value': value });
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor: attacker as unknown as Actor }),
    flavor: text('focusLost', { name: attacker.name }),
  });
  await message.setFlag(MODULE_ID, VINE_FLAG, { ...test, applied: true });
}

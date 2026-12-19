/**
 * La chute à 0 et le retour au-dessus, vus par le seul client qui fait la modification : le passage de plus de 0 à 0
 * (dégâts, fiche, barre du jeton), l'inverse (soin, dégâts annulés, fiche), et le dégât reçu à 0, que seul le hook
 * `applyDamage` du système signale.
 */
import { MODULE_ID } from '../../constants';
import { postCard, postRecoveryCard } from './card';
import { canFall, type FallActor } from './system';

interface Options {
  /** La santé d'avant, par acteur : un même lot d'options peut en modifier plusieurs. */
  cacZeroHealth?: Record<string, number>;
}

const health = (actor: FallActor) => actor.system.resources.hea.value;

export function rememberHealth(actor: FallActor, options: Options): void {
  if (!canFall(actor)) return;
  (options.cacZeroHealth ??= {})[actor.uuid] = health(actor);
}

export async function detectChange(
  actor: FallActor,
  options: Options,
  userId: string,
): Promise<void> {
  if (userId !== game.user!.id) return;
  const before = options.cacZeroHealth?.[actor.uuid];
  if (before === undefined || before > 0 === health(actor) > 0) return;

  if (before <= 0) {
    if (!actor.statuses.has('unconscious')) return;
    const fall = (actor.getFlag(MODULE_ID, 'fall') as string | undefined) ?? null;
    await postRecoveryCard(actor, { actor: actor.uuid, fall });
    return;
  }

  const fall = foundry.utils.randomID();
  await actor.setFlag(MODULE_ID, 'fall', fall);
  await postCard(actor, { actor: actor.uuid, fall, injuryOnly: false });
}

/**
 * `damage.dealt` à 0 : la santé n'a pas bougé. Le passage à 0, qui déclenche le même hook, a retiré de la santé ; un soin
 * a un `calculated` négatif, un dégât entièrement absorbé un `calculated` nul.
 */
export async function detectHit(
  actor: FallActor,
  damage: { calculated: number; dealt?: number },
): Promise<void> {
  if (!canFall(actor) || health(actor) > 0) return;
  if (damage.dealt !== 0 || damage.calculated <= 0) return;

  const fall = (actor.getFlag(MODULE_ID, 'fall') as string | undefined) ?? null;
  await postCard(actor, { actor: actor.uuid, fall, injuryOnly: true });
}

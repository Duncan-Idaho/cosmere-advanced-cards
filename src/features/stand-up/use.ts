/** L'usage de l'action : l'effet du fork d'Advanced Encounters, ou Prone retiré avec un rappel. */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { STAND_UP_ID, type StandUpActor } from './action';
import { standUpByEncounters } from './encounters';

export interface UsedAction {
  system: { id?: string };
  actor?: ProneActor | null;
}

export interface ProneActor extends Pick<StandUpActor, 'uuid' | 'isOwner' | 'statuses'> {
  name: string;
  toggleStatusEffect(status: string, options: { active: boolean }): Promise<unknown>;
  testUserPermission(user: unknown, permission: 'OWNER'): boolean;
}

const text = (key: string, name: string) =>
  game.i18n!.format(`${MODULE_ID}.standUp.${key}`, { name });

async function removeProne(actor: ProneActor): Promise<void> {
  await actor.toggleStatusEffect('prone', { active: false });
  if (actor.statuses.has('prone')) {
    // Prone porté par un effet à plusieurs états : le système ne le retire pas ainsi.
    ui.notifications!.warn(text('cannotRemove', actor.name));
    return;
  }
  const users = game.users as unknown as { filter(test: (user: unknown) => boolean): unknown[] };
  const owners = users.filter((user) => actor.testUserPermission(user, 'OWNER'));
  await (
    globalThis as unknown as { ChatMessage: { create(data: object): Promise<unknown> } }
  ).ChatMessage.create({
    content: `<p class="cac-stand-up">${foundry.utils.escapeHTML(text('reminder', actor.name))}</p>`,
    speaker: { alias: actor.name },
    whisper: owners.map((user) => (user as { id: string }).id),
  });
}

async function standUp(actor: ProneActor): Promise<void> {
  if (!actor.statuses.has('prone')) return;
  const outcome = await standUpByEncounters(actor);
  if (outcome === 'refused') ui.notifications!.warn(text('forbidden', actor.name));
  if (outcome === 'absent') await removeProne(actor);
}

/** Les acteurs en train de se relever : deux clics ne font qu'un effet. */
const pending = new Set<string>();

/** `cosmere-rpg.preUseItem` : `false` arrête l'usage normal (ni carte, ni jet, ni décompte par le suivi). */
export function onPreUse(item: UsedAction, options: { actor?: ProneActor }): boolean {
  if (item.system.id !== STAND_UP_ID) return true;
  const actor = item.actor ?? options.actor;
  if (!actor?.isOwner || pending.has(actor.uuid)) return false;
  pending.add(actor.uuid);
  standUp(actor)
    .catch((error: unknown) => logFeatureError('standUp', error))
    .finally(() => pending.delete(actor.uuid));
  return false;
}

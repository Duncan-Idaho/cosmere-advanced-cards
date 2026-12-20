/**
 * *Exhausted* baisse de 1 après chaque repos long (#97). Le système 3.1.2 ne le fait pas (`longRest`, `actor.ts`, note
 * « TODO ») ; il appelle le hook `cosmere-rpg.rest` après la mise à jour, sur le seul client qui a reposé l'acteur, et
 * jamais si le dialogue est annulé ou si `preRest` refuse. On baisse l'effet posé directement sur l'acteur au plus gros
 * niveau ; un effet rangé dans un objet (une blessure) est laissé : c'est l'objet qui décide.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { exhaustedLevel } from './state';

const SYSTEM_REST = 'cosmere-rpg.rest';

interface ExhaustedEffect {
  statuses: Set<string>;
  system: { stacks?: number | null };
  update(data: object): Promise<unknown>;
  delete(): Promise<unknown>;
}

export interface RestActor {
  name: string;
  /** Les effets posés directement sur l'acteur (pas ceux de ses objets). */
  effects: Iterable<ExhaustedEffect>;
  appliedEffects: Iterable<ExhaustedEffect>;
  statuses: Set<string>;
  testUserPermission(user: unknown, permission: 'OWNER'): boolean;
}

type On = (hook: string, callback: (...args: never[]) => void) => void;

export function watchRests(isActive: () => boolean): void {
  (Hooks.on.bind(Hooks) as unknown as On)(SYSTEM_REST, (actor: RestActor, type: string) => {
    if (type === 'long' && isActive())
      void lowerExhausted(actor).catch((e) => logFeatureError('conditions', e));
  });
}

/** Baisse d'un cran l'effet direct le plus haut ; rend le niveau d'après, ou `null` si rien n'a changé. */
export async function lowerExhausted(actor: RestActor): Promise<number | null> {
  let target: ExhaustedEffect | undefined;
  for (const effect of actor.effects) {
    if (!effect.statuses.has('exhausted')) continue;
    if (!target || (effect.system.stacks ?? 1) > (target.system.stacks ?? 1)) target = effect;
  }
  if (!target) return null;

  const stacks = target.system.stacks ?? 1;
  if (stacks <= 1) await target.delete();
  else await target.update({ 'system.stacks': stacks - 1 });

  // Lu sur l'acteur : d'autres effets (une blessure) peuvent garder l'état.
  await postMessage(actor, exhaustedLevel(actor));
  return stacks - 1;
}

async function postMessage(actor: RestActor, level: number): Promise<void> {
  const key = `${MODULE_ID}.conditions.exhaustedRest.${level > 0 ? 'lowered' : 'removed'}`;
  const content = document.createElement('div');
  content.className = 'chat-card cac-exhausted-rest';
  const line = document.createElement('p');
  line.textContent = game.i18n!.format(key, { name: actor.name, level: String(level) });
  content.append(line);
  const users = (game as unknown as { users: Iterable<{ id: string }> }).users;
  await ChatMessage.create({
    content: content.outerHTML,
    speaker: ChatMessage.getSpeaker({ actor: actor as unknown as Actor }),
    whisper: [...users].filter((u) => actor.testUserPermission(u, 'OWNER')).map((u) => u.id),
  } as never);
}

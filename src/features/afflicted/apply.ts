/**
 * Poser l'état : ce qu'on a le droit de modifier est modifié ici, le reste est demandé au MJ actif par le canal du
 * module, qui refait les vérifications sur la carte.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { buildEffect, type Input } from '../valued-conditions/effect';
import { effectText, placeEffect, type ValuedActor } from '../valued-conditions';

const CHANNEL = `module.${MODULE_ID}`;

export interface Request {
  type: 'afflicted';
  messageId: string;
  targets: string[];
  input: Input;
  userId: string;
}

export type Target = ValuedActor & {
  uuid: string;
  testUserPermission(user: unknown, level: string): boolean;
};

interface Users {
  get(id: string): { id: string } | undefined;
  activeGM?: { isSelf: boolean } | null;
}

interface Socket {
  on(channel: string, handler: (data: Request) => void): void;
  emit(channel: string, data: Request): void;
}

const socket = () => (game as unknown as { socket: Socket }).socket;
export const users = () => (game as unknown as { users: Users }).users;

export const actorOf = (uuid: string) =>
  (globalThis as unknown as { fromUuidSync(uuid: string): Target | null }).fromUuidSync(uuid);

export const isImmune = (actor: Target) => !!actor.system.immunities?.condition?.afflicted;

async function place(targets: Target[], input: Input): Promise<void> {
  const effect = buildEffect('afflicted', input, effectText);
  if (!effect) return;
  for (const target of targets) await placeEffect(target, effect);
}

/** Sur les cibles possédées, tout de suite ; sur les autres, par le MJ actif. */
export async function send(targets: Target[], input: Input, messageId: string): Promise<void> {
  const others = targets.filter((target) => !target.isOwner);
  if (others.length) {
    socket().emit(CHANNEL, {
      type: 'afflicted',
      messageId,
      targets: others.map((target) => target.uuid),
      input,
      userId: game.user!.id,
    });
  }
  await place(
    targets.filter((target) => target.isOwner),
    input,
  );
}

/**
 * Le MJ actif, pour un joueur : seulement depuis une carte dont il possède le lanceur et qui annonce l'état
 * (`announces`), et jamais sur un immunisé.
 */
export function listen(announces: (messageId: string) => Target | null): void {
  socket().on(CHANNEL, (request) => {
    if (request?.type !== 'afflicted' || !users().activeGM?.isSelf) return;
    const user = users().get(request.userId);
    const caster = announces(request.messageId);
    if (!user || !caster?.testUserPermission(user, 'OWNER')) return;
    const targets = request.targets
      .map(actorOf)
      .filter((target): target is Target => !!target && !isImmune(target));
    place(targets, request.input).catch((error: unknown) =>
      logFeatureError('afflictedButton', error),
    );
  });
}

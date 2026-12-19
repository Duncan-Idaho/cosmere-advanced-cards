/**
 * Ce qui concerne la chute d'un PNJ reste au MJ. Le chuchotement ne suffit pas : Foundry montre aux joueurs un jet
 * chuchoté (« a lancé des dés en privé »), et son auteur voit son message. Le message est donc aussi marqué, rendu
 * invisible et masqué à qui n'est pas MJ.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { SYSTEM_ID, type FallActor } from './system';

export const GM_ONLY_FLAG = 'gmOnly';

export const gmIds = () =>
  [...(game as unknown as { users: Iterable<{ id: string; isGM: boolean }> }).users]
    .filter((user) => user.isGM)
    .map((user) => user.id);

interface NewMessage {
  speaker: { actor?: string | null; token?: string | null };
  flags: Record<
    string,
    { message?: { type?: string }; injuryEffect?: { source: string } } | undefined
  >;
  updateSource(changes: object): void;
}

/** L'acteur dont le jet de blessure vient de sa carte, le temps du jet. */
let rolling: FallActor | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** `rollInjury` du système crée un message public : le jet lancé ici est restreint à sa création. */
export function rollForGm(actor: FallActor): Promise<void> {
  // Un jet à la fois : deux jetons d'un même modèle ne se confondent pas.
  const run = queue.then(async () => {
    rolling = actor;
    try {
      await actor.rollInjury();
    } finally {
      rolling = null;
    }
  });
  queue = run.catch(() => {});
  return run;
}

const isRolledInjury = ({ flags, speaker }: NewMessage) =>
  !!rolling &&
  flags[SYSTEM_ID]?.message?.type === 'injury' &&
  speaker.actor === rolling.id &&
  (!rolling.isToken || speaker.token === rolling.token?.id);

/** Le jet d'effet (`injury-effect`) d'une blessure réservée au MJ le reste. */
function followsGmOnly({ flags }: NewMessage): boolean {
  const source = flags[MODULE_ID]?.injuryEffect?.source;
  if (!source) return false;
  const { messages } = game as unknown as {
    messages: { get(id: string): { getFlag(scope: string, key: string): unknown } | undefined };
  };
  return !!messages.get(source)?.getFlag(MODULE_ID, GM_ONLY_FLAG);
}

/**
 * Foundry tient un jet chuchoté pour visible de tous : le masquer à l'affichage ne suffit pas, la pastille du journal
 * s'allumait chez les joueurs. La marque rend le message invisible à qui n'est pas MJ.
 */
function hideVisibility(): void {
  const { documentClass } = (
    CONFIG as unknown as { ChatMessage: { documentClass: { prototype: object } } }
  ).ChatMessage;
  let owner: object | null = documentClass.prototype;
  while (owner && !Object.hasOwn(owner, 'visible')) owner = Object.getPrototypeOf(owner);
  const inherited = owner && Object.getOwnPropertyDescriptor(owner, 'visible')?.get;
  if (!inherited)
    return logFeatureError('zeroHealth', new Error('ChatMessage#visible introuvable'));
  Object.defineProperty(documentClass.prototype, 'visible', {
    configurable: true,
    get(this: { getFlag(scope: string, key: string): unknown }) {
      if (!game.user!.isGM && this.getFlag(MODULE_ID, GM_ONLY_FLAG)) return false;
      return inherited.call(this) as boolean;
    },
  });
}

export function restrictMessages(): void {
  const hooks = Hooks as unknown as { on(name: string, callback: (m: NewMessage) => void): void };
  // Au `setup`, la classe des messages du système est en place dans CONFIG.
  hooks.on('setup', hideVisibility);
  hooks.on('preCreateChatMessage', (message) => {
    if (!isRolledInjury(message) && !followsGmOnly(message)) return;
    message.updateSource({
      whisper: gmIds(),
      blind: false,
      // Le son des dés s'entendrait chez les joueurs.
      sound: null,
      [`flags.${MODULE_ID}.${GM_ONLY_FLAG}`]: true,
    });
  });
}

/** Masque la carte réservée au MJ ; rend vrai si elle l'est. */
export function hideFromPlayers(
  message: { getFlag(scope: string, key: string): unknown },
  html: HTMLElement,
): boolean {
  if (game.user!.isGM || !message.getFlag(MODULE_ID, GM_ONLY_FLAG)) return false;
  html.style.display = 'none';
  return true;
}

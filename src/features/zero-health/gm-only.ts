/**
 * Ce qui concerne la chute d'un PNJ reste au MJ. Le chuchotement ne suffit pas : Foundry montre aux joueurs un jet
 * chuchoté (« a lancé des dés en privé »), et son auteur voit son message. Le message est donc aussi marqué, rendu
 * invisible et masqué à qui n'est pas MJ.
 */
import { gmIds } from '../../cards';
import { MODULE_ID } from '../../constants';
import { wrap } from '../../wrap';
import { logFeatureError } from '../log';
import { SYSTEM_ID, type FallActor } from './system';

export const GM_ONLY_FLAG = 'gmOnly';

/** La table des effets de blessure du système (`src/packs/tables/injury-effects.json`, 3.1.2), que tire le socle. */
const EFFECTS_TABLE_ID = 'VZKozajxpYEmjeL5';

interface NewMessage {
  speaker: { actor?: string | null; token?: string | null };
  whisper?: string[];
  flags: Record<string, { message?: { type?: string }; RollTable?: string } | undefined>;
  updateSource(changes: object): void;
}

/** L'acteur dont le jet de blessure vient de sa carte, le temps du jet. */
let rolling: FallActor | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** `rollInjury` du système, ou le jet donné, crée un message public : il est restreint à sa création. */
export function rollForGm(
  actor: FallActor,
  roll: () => Promise<unknown> = () => actor.rollInjury(),
): Promise<void> {
  // Un jet à la fois : deux jetons d'un même modèle ne se confondent pas.
  const run = queue.then(async () => {
    rolling = actor;
    try {
      await roll();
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

/**
 * L'effet d'une blessure réservée au MJ : le socle le tire à la table du système et chuchote son message aux mêmes
 * personnes que la carte de blessure.
 */
function isGmEffect({ flags, whisper = [] }: NewMessage): boolean {
  if (flags.core?.RollTable !== EFFECTS_TABLE_ID || !whisper.length) return false;
  const gms = gmIds();
  return whisper.every((id) => gms.includes(id));
}

/**
 * Foundry tient un jet chuchoté pour visible de tous : le masquer à l'affichage ne suffit pas, la pastille du journal
 * s'allumait chez les joueurs. La marque rend le message invisible à qui n'est pas MJ.
 */
function hideVisibility(): void {
  const { documentClass } = (
    CONFIG as unknown as { ChatMessage: { documentClass: { prototype: object } } }
  ).ChatMessage;
  const found = wrap<{ getFlag(scope: string, key: string): unknown }>(
    documentClass.prototype,
    'CONFIG.ChatMessage.documentClass.prototype',
    'visible',
    function (original) {
      if (!game.user!.isGM && this.getFlag(MODULE_ID, GM_ONLY_FLAG)) return false;
      return original();
    },
    { mixed: true },
  );
  if (!found) logFeatureError('zeroHealth', new Error('ChatMessage#visible introuvable'));
}

export function restrictMessages(): void {
  const hooks = Hooks as unknown as { on(name: string, callback: (m: NewMessage) => void): void };
  // Au `setup`, la classe des messages du système est en place dans CONFIG.
  hooks.on('setup', hideVisibility);
  hooks.on('preCreateChatMessage', (message) => {
    if (!isRolledInjury(message) && !isGmEffect(message)) return;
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

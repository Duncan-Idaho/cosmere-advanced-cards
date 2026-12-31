/**
 * Les cibles touchées ou effleurées (#152). Le système n'enregistre pas l'issue d'une attaque par cible, et le total du
 * jet ne la dit pas sûrement (seuil relevé par le MJ, autre défense). Seuls comptent donc les clics sur « infliger des
 * dégâts » de la carte d'attaque : qui a reçu les dégâts est touché, ou effleuré selon la bascule de la carte.
 */
import { MODULE_ID } from '../../constants';
import { ces } from '../../ces';
import { wrap } from '../../wrap';
import { logFeatureError } from '../log';

const STRUCK = 'struck';

export type Strike = 'hit' | 'graze';

export interface Struck {
  hit: string[];
  graze: string[];
  /** Ceux à qui l'état est déjà posé. */
  done: string[];
}

interface Attack {
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  canUserModify(user: unknown, action: 'update'): boolean;
  /** La bascule dégâts complets / effleurement du système (`rpg:src/system/documents/chat-message.ts:45`). */
  useGraze?: boolean;
}

interface AimedItem {
  system: { damage?: { formula?: string | null } };
}

const itemOfCard = (message: Pick<Attack, 'getFlag'>) => {
  const uuid = message.getFlag('cosmere-rpg', 'message.item');
  return typeof uuid === 'string' ? uuid : null;
};

/**
 * Ce qu'il faut avoir subi pour que les effets de cet objet sur les cibles se posent, ou `null` : ils ne dépendent pas
 * tous d'une touche, ou l'objet n'a pas de dégâts à infliger.
 */
export function strikeNeeded(item: AimedItem | null): Strike | null {
  if (!item?.system.damage?.formula) return null;
  const aimed = ces()
    .catalog.find(item as never)
    ?.applies?.filter(({ target, on }) => target === 'targets' && on !== 'infuse');
  if (!aimed?.length || aimed.some(({ on }) => on === 'use')) return null;
  return aimed.every(({ on }) => on === 'graze') ? 'graze' : 'hit';
}

const attackOf = (item: string) =>
  [...(game as unknown as { messages: { contents: Attack[] } }).messages.contents]
    .reverse()
    .find((message) => itemOfCard(message) === item);

export function struckBy(item: string): Struck {
  const found = attackOf(item)?.getFlag(MODULE_ID, STRUCK) as Partial<Struck> | undefined;
  return { hit: found?.hit ?? [], graze: found?.graze ?? [], done: found?.done ?? [] };
}

/** Ceux que les effets attendent encore. */
export function pending(item: string, needed: Strike): string[] {
  const { hit, graze, done } = struckBy(item);
  const struck = new Set(needed === 'graze' ? [...hit, ...graze] : hit);
  return [...struck].filter((uuid) => !done.includes(uuid));
}

/** Les écritures l'une après l'autre : le système inflige les dégâts à toutes les cibles à la fois. */
let queue: Promise<unknown> = Promise.resolve();

export function note(item: string, key: keyof Struck, uuids: string[]): Promise<boolean> {
  const next = queue.then(async () => {
    const attack = attackOf(item);
    if (!attack?.canUserModify(game.user, 'update')) return false;
    const struck = struckBy(item);
    const added = uuids.filter((uuid) => !struck[key].includes(uuid));
    if (!added.length) return false;
    await attack.setFlag(MODULE_ID, STRUCK, { ...struck, [key]: [...struck[key], ...added] });
    return true;
  });
  queue = next.catch(() => {});
  return next;
}

/** Qui veut savoir qu'une cible a reçu les dégâts complets d'une carte : chez qui les a infligés (#176). */
type HitListener = (message: Attack, target: string) => Promise<unknown>;
const listeners = new Set<HitListener>();
export const onHit = (listener: HitListener) => void listeners.add(listener);

/** Le dernier clic sur un bouton de dégâts d'une carte : les dégâts qui suivent, du même objet, sont les siens. */
let click: { item: string; strike: Strike; message: Attack } | null = null;

function onInteract(message: Attack, event: { currentTarget?: unknown }): void {
  const button = event.currentTarget as { dataset?: Record<string, string> } | undefined;
  const { action, multiplier } = button?.dataset ?? {};
  if (action !== 'apply-damage') return;
  // Des soins effacent le clic de dégâts précédent.
  const item = Number(multiplier) > 0 ? itemOfCard(message) : null;
  click = item ? { item, strike: message.useGraze ? 'graze' : 'hit', message } : null;
}

interface Damaged {
  uuid: string;
}

/**
 * Les clics sont écoutés par le hook d'interaction du système, et les dégâts appliqués par `applyDamage` : une fenêtre de
 * modificateur fermée n'inflige rien. `onStruck` : chez qui a cliqué, après la note.
 */
export function installStrikes(
  actorClass: { prototype: object },
  onStruck: (item: string) => Promise<void>,
): void {
  const hooks = Hooks as unknown as { on(name: string, callback: unknown): void };
  hooks.on('cosmere-rpg.chatMessageInteract', onInteract);
  wrap<Damaged>(
    actorClass.prototype,
    'CONFIG.Actor.documentClass.prototype',
    'applyDamage',
    async function (wrapped, ...args) {
      // Lu avant d'attendre : un autre clic peut passer pendant l'application.
      const from = click;
      const result = await wrapped(...args);
      const options = args[1] as { originatingItem?: { uuid?: string } } | undefined;
      if (from && options?.originatingItem?.uuid === from.item) {
        if (from.strike === 'hit') {
          for (const listener of listeners) {
            listener(from.message, this.uuid).catch((error: unknown) =>
              logFeatureError('strikes', error),
            );
          }
        }
        const needed = strikeNeeded(
          (
            globalThis as unknown as { fromUuidSync(uuid: string, options: object): AimedItem }
          ).fromUuidSync(from.item, { strict: false }),
        );
        if (needed) {
          note(from.item, from.strike, [this.uuid])
            .then((added) => (added ? onStruck(from.item) : undefined))
            .catch((error: unknown) => logFeatureError('strikes', error));
        }
      }
      return result;
    },
  );
}

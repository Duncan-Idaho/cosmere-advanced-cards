/** Ce que les cartes du module ont en commun : leur envoi, leurs boutons, et leur suivi de l'état du personnage. */
import type { UndoToken } from './ces';
import { MODULE_ID } from './constants';
import { logFeatureError } from './features/log';

export interface CardActor {
  uuid: string;
  name: string;
  type: string;
  isOwner: boolean;
  testUserPermission(user: unknown, permission: 'OWNER'): boolean;
}

export interface CardMessage {
  id: string;
  isContentVisible: boolean;
  getFlag(scope: string, key: string): unknown;
}

interface User {
  id: string;
  isGM: boolean;
}

const users = () => [...(game as unknown as { users: Iterable<User> }).users];

export const hasActiveGM = () =>
  !!(game as unknown as { users: { activeGM?: unknown } }).users.activeGM;

export const gmIds = () => users().flatMap(({ id, isGM }) => (isGM ? [id] : []));

/** Les propriétaires du personnage (le MJ possède tout) ; pour un adversaire, le MJ seul. */
export const ownerIds = (actor: CardActor) =>
  actor.type === 'adversary'
    ? gmIds()
    : users().flatMap((user) =>
        user.isGM || actor.testUserPermission(user, 'OWNER') ? [user.id] : [],
      );

export const actorFromUuid = <Actor extends CardActor = CardActor>(uuid: string) =>
  (globalThis as unknown as { fromUuidSync(uuid: string): Actor | null }).fromUuidSync(uuid);

interface Combatant {
  id: string;
  hidden: boolean;
  actor: { uuid: string } | null;
}

const combats = () => [
  ...(
    game as unknown as {
      combats: Iterable<{ id: string; started: boolean; combatants: Iterable<Combatant> }>;
    }
  ).combats,
];

/** Le combattant de ce personnage dans une rencontre lancée, ou `null`. */
export function combatantOf(uuid: string): { combat: string; combatant: string } | null {
  for (const { id: combat, started, combatants } of combats()) {
    if (!started) continue;
    for (const { id, actor } of combatants) {
      if (actor?.uuid === uuid) return { combat, combatant: id };
    }
  }
  return null;
}

/** Tous ses combattants sont cachés : les joueurs ne doivent rien en lire. */
export function isHidden(actor: string, combat?: string, combatant?: string): boolean {
  const own = combats()
    .filter(({ id }) => !combat || id === combat)
    .flatMap(({ combatants }) => [...combatants])
    .filter((one) => (combatant ? one.id === combatant : one.actor?.uuid === actor));
  return own.length > 0 && own.every(({ hidden }) => hidden);
}

export const statusLabel = (status: string) => {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE: { statuses: Record<string, { label: string } | undefined> };
  };
  const label = COSMERE.statuses[status]?.label;
  // Braced est au socle, pas au système.
  return label ? game.i18n!.localize(label) : status.charAt(0).toUpperCase() + status.slice(1);
};

interface WithEffects {
  effects?: {
    get(id: string): { statuses: Set<string>; system: { stacks?: number | null } } | undefined;
  };
}

/** L'état retiré est déjà revenu, ou son niveau : rien à annuler. */
export function isBack(actor: object, { effect }: UndoToken): boolean {
  const { _id, statuses, system } = effect as {
    _id: string;
    statuses?: string[];
    system?: { stacks?: number };
  };
  const current = (actor as WithEffects).effects?.get(_id);
  if (!current || !(statuses ?? []).every((status) => current.statuses.has(status))) return false;
  return 'name' in effect || (current.system.stacks ?? 1) >= (system?.stacks ?? 1);
}

/** Le corps d'une carte : un paragraphe par ligne. `className` est sa section, où les boutons s'ajoutent. */
export function cardContent(className: string, lines: readonly string[]): string {
  const content = document.createElement('div');
  content.className = `chat-card ${className}`;
  for (const line of lines) {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    content.append(paragraph);
  }
  return content.outerHTML;
}

/** `whisper` vide : tout le monde. */
export async function postCard(
  actor: CardActor,
  content: string,
  whisper: readonly string[],
  flags: object,
  more: object = {},
): Promise<void> {
  await ChatMessage.create({
    content,
    speaker: ChatMessage.getSpeaker({ actor: actor as unknown as Actor }),
    whisper: [...whisper],
    flags: { [MODULE_ID]: flags },
    ...more,
  } as never);
}

/** Un bouton de carte : une fois cliqué, il attend la fin du geste, et revient si celui-ci échoue. */
export function cardButton(
  feature: string,
  message: CardMessage,
  { className, icon, label }: { className: string; icon: string; label: string },
  enabled: boolean,
  /** Rend vrai si le bouton peut resservir. */
  onClick: () => Promise<boolean | void>,
): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.disabled = !enabled;
  const glyph = document.createElement('i');
  glyph.className = `fa-solid ${icon}`;
  element.append(glyph, ` ${label}`);
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même veto que les boutons du système (`rpg:src/system/documents/chat-message.ts:1160-1167`).
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call('cosmere-rpg.chatMessageInteract', message, event) === false) return;
    element.disabled = true;
    onClick().then(
      (again) => {
        if (again) element.disabled = false;
      },
      (error: unknown) => {
        element.disabled = false;
        logFeatureError(feature, error);
      },
    );
  });
  return element;
}

const RECENT = 30;
const DELAY = 100;

/**
 * Redessine une carte du journal. Foundry ajoute au journal un message qui n'y est pas, sans regarder s'il est visible :
 * une carte chuchotée au MJ paraîtrait chez les joueurs.
 */
export function redraw(message: object): void {
  if ((message as { visible?: boolean }).visible === false) return;
  const { chat } = ui as unknown as { chat?: { updateMessage(message: unknown): unknown } };
  void chat?.updateMessage(message);
}

/** Redessine les cartes récentes qui portent un de ces drapeaux quand un personnage ou un combattant change. */
export function followActors(flags: readonly string[], isActive: () => boolean): void {
  let pending = false;
  const redrawAll = () => {
    pending = false;
    const { messages } = game as unknown as { messages: { contents: CardMessage[] } };
    for (const message of messages.contents.slice(-RECENT)) {
      if (flags.some((flag) => message.getFlag(MODULE_ID, flag))) redraw(message);
    }
  };
  const on = Hooks.on.bind(Hooks) as unknown as (hook: string, callback: () => void) => void;
  for (const hook of [
    'updateActor',
    'createActiveEffect',
    'updateActiveEffect',
    'deleteActiveEffect',
    'createCombatant',
    'updateCombatant',
    'deleteCombatant',
    'deleteCombat',
  ]) {
    on(hook, () => {
      if (pending || !isActive()) return;
      pending = true;
      setTimeout(redrawAll, DELAY);
    });
  }
}

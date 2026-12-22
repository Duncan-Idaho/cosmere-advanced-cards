/**
 * « Se relever » (#122) : une action gratuite, ajoutée au personnage quand il devient Prone et retirée quand il ne
 * l'est plus. Un seul client écrit : le MJ actif, ou sans MJ celui qui a fait le changement.
 */
import { MODULE_ID } from '../../constants';
import { syncAction, type StandUpActor } from './action';
import { onPreUse, type ProneActor, type UsedAction } from './use';

const SETTING = 'standUp';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.standUp': boolean;
  }
}

type On = (hook: string, callback: (...args: never[]) => unknown) => void;

interface Parent {
  documentName?: string;
  parent?: Parent | null;
}

/** L'acteur qu'un effet touche : son parent, ou celui de l'objet qui le porte. */
function actorOf(document: Parent): StandUpActor | null {
  for (let current = document.parent; current; current = current.parent) {
    if (current.documentName === 'Actor') return current as unknown as StandUpActor;
  }
  return null;
}

function writes(userId?: string): boolean {
  const users = game.users as unknown as { activeGM?: { isSelf: boolean } | null };
  if (users.activeGM) return users.activeGM.isSelf;
  return userId === game.user!.id;
}

function sync(actor: StandUpActor | null, userId: string): void {
  if (actor?.isOwner && writes(userId)) void syncAction(actor, isActive());
}

/** Tous les personnages du monde : au démarrage, et quand le réglage change. */
function syncAll(): void {
  if (!writes()) return;
  for (const actor of game.actors as unknown as Iterable<StandUpActor>) {
    void syncAction(actor, isActive());
  }
}

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: syncAll,
  });

  const on = Hooks.on.bind(Hooks) as unknown as On;
  for (const hook of ['createActiveEffect', 'deleteActiveEffect']) {
    on(hook, (effect: Parent, _options: object, userId: string) => sync(actorOf(effect), userId));
  }
  on('updateActiveEffect', (effect: Parent, _changes: object, _options: object, userId: string) =>
    sync(actorOf(effect), userId),
  );
  // Un objet porte parfois l'état avec lui.
  for (const hook of ['createItem', 'deleteItem']) {
    on(
      hook,
      (item: Parent & { system: { id?: string } }, _options: object, userId: string) =>
        item.system.id !== 'cac-stand-up' && sync(actorOf(item), userId),
    );
  }
  on('createActor', (actor: StandUpActor, _options: object, userId: string) => sync(actor, userId));
  on('ready', syncAll);
  on('cosmere-rpg.preUseItem', (item: UsedAction, options: { actor?: ProneActor }) =>
    isActive() ? onPreUse(item, options) : true,
  );
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Rien à ajouter aux cartes : l'action n'en crée pas. */
export function onRenderCard(): void {}

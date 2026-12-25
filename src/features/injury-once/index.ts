/**
 * Une seule blessure par carte : la flèche « Apply Injury » du système (3.1.2) en ajoute une à chaque clic. La blessure
 * retient sa carte ; le socle la complète, chez qui a cliqué.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';

/** Drapeau de la blessure : le message de blessure d'origine. */
const SOURCE = 'injuryEffect';
/** Le temps laissé à une blessure pour exister avant qu'un nouveau clic soit admis. */
const PENDING_MS = 5000;

interface Injured {
  items: Iterable<{ getFlag(scope: string, key: string): unknown }>;
}

interface Injury {
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

/** Les cartes dont la blessure est en cours de création sur ce client, avec l'heure du clic. */
const pending = new Map<string, number>();

/** `cosmere-rpg.preApplyInjury` : faux arrête le système. */
export function admit(message: { id: string }, actor: Injured | null): boolean {
  if (!actor) return true;
  const added = [...actor.items].some((item) => item.getFlag(MODULE_ID, SOURCE) === message.id);
  if (added) ui.notifications!.warn(game.i18n!.localize(`${MODULE_ID}.injury.alreadyAdded`));
  if (added || Date.now() - (pending.get(message.id) ?? -PENDING_MS) < PENDING_MS) return false;
  pending.set(message.id, Date.now());
  return true;
}

export function register(): void {
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => unknown): void;
  };
  hooks.on('cosmere-rpg.preApplyInjury', admit);
  hooks.on(
    'cosmere-rpg.applyInjury',
    (message: { id: string }, _actor: unknown, injury: Injury) => {
      injury
        .setFlag(MODULE_ID, SOURCE, message.id)
        .catch((error: unknown) => logFeatureError('injuryOnce', error))
        .finally(() => pending.delete(message.id));
    },
  );
}

export function isActive(): boolean {
  return true;
}

/** La carte de blessure reste celle du système. */
export function onRenderCard(): void {}

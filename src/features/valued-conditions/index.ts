/**
 * États qui portent une valeur (#121) : un clic à la main sur la fiche ou la palette du jeton demande la valeur. Seuls
 * ces deux gestes sont pris : actions, objets, macros et autres modules posent leurs états comme avant. Le clic est
 * arrêté avant le système et Foundry, qui ne savent poser qu'un effet par état.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { askValue } from './dialog';
import {
  buildEffect,
  isValuedStatus,
  type EffectText,
  type Input,
  type ValuedEffect,
  type ValuedStatus,
} from './effect';

const SETTING = 'valuedConditions';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.valuedConditions': boolean;
  }
}

interface SheetEffect {
  id: string;
  name: string;
  statuses: Set<string>;
}

export interface ValuedActor {
  name: string;
  isOwner: boolean;
  system: { immunities?: { condition?: Record<string, boolean | undefined> } };
  /** Les effets posés sur l'acteur lui-même : ceux de ses objets ne se retirent pas d'ici. */
  effects: Iterable<SheetEffect>;
  createEmbeddedDocuments(type: string, data: object[], operation: object): Promise<unknown>;
  deleteEmbeddedDocuments(type: string, ids: string[]): Promise<unknown>;
}

interface StatusConfig {
  label: string;
  icon: string;
}

interface CosmereConfig {
  statuses: Record<string, StatusConfig>;
  attributes: Record<string, { label: string }>;
}

const config = () => (CONFIG as unknown as { COSMERE: CosmereConfig }).COSMERE;

export const effectText: EffectText = {
  status: (status) => game.i18n!.localize(config().statuses[status]!.label),
  attribute: (id) => game.i18n!.localize(config().attributes[id]!.label),
  icon: (status) => config().statuses[status]!.icon,
};

/** Pose l'effet d'un état à valeur sur l'acteur : la saisie à la main et la carte d'un pouvoir (#126) passent ici. */
export async function placeEffect(
  actor: Pick<ValuedActor, 'createEmbeddedDocuments'>,
  effect: ValuedEffect,
  { overlay = false } = {},
): Promise<void> {
  const overlaid = overlay ? { core: { overlay: true } } : {};
  // Le système 3.1.2 lit `this.id.startsWith` dès la création d'un effet à un seul état
  // (`documents/active-effect.ts:27`) : sans identifiant, la création échoue.
  const data = {
    ...effect,
    _id: foundry.utils.randomID(),
    flags: { ...effect.flags, ...overlaid },
  };
  await actor.createEmbeddedDocuments('ActiveEffect', [data], { keepId: true });
}

/** Une seule fenêtre à la fois par acteur et par état. */
const open = new Set<string>();

export async function manage(
  actor: ValuedActor,
  status: ValuedStatus,
  { overlay = false } = {},
): Promise<void> {
  const label = effectText.status(status);
  if (actor.system.immunities?.condition?.[status]) {
    const data = { actor: actor.name, condition: label };
    ui.notifications!.warn(game.i18n!.format('GENERIC.Warning.ActorConditionImmune', data));
    return;
  }
  const key = `${(actor as unknown as { uuid: string }).uuid}.${status}`;
  if (open.has(key)) return;
  open.add(key);
  try {
    const title = game.i18n!.format(`${MODULE_ID}.valuedConditions.title`, {
      condition: label,
      actor: actor.name,
    });
    let input: Input = {};
    for (;;) {
      const existing = [...actor.effects].filter((effect) => effect.statuses.has(status));
      const choice = await askValue(title, status, existing, input);
      if (!choice) return;
      if (choice.action === 'remove') {
        // Retiré entre-temps par quelqu'un d'autre : rien à supprimer pour celui-là.
        const present = new Set([...actor.effects].map((effect) => effect.id));
        const ids = choice.ids.filter((id) => present.has(id));
        if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
        return;
      }
      const effect = buildEffect(status, choice.input, effectText);
      if (effect) {
        await placeEffect(actor, effect, { overlay });
        return;
      }
      // La fenêtre revient avec la saisie, pour la corriger.
      input = choice.input;
      ui.notifications!.warn(game.i18n!.localize(`${MODULE_ID}.valuedConditions.invalid`));
    }
  } finally {
    open.delete(key);
  }
}

interface Surface {
  /** L'élément cliqué qui désigne un état. */
  control: string;
  status(element: Element): string | undefined;
  events: readonly ('click' | 'contextmenu')[];
}

const SHEET: Surface = {
  control: '.conditions-set.editable [data-action="cycle-condition"]',
  status: (element) => element.closest('[data-id]')?.getAttribute('data-id') ?? undefined,
  events: ['click'],
};

/** Le clic droit de la palette pose l'état en surimpression : il demande la valeur aussi. */
const HUD: Surface = {
  control: '.status-effects [data-status-id]',
  status: (element) => element.getAttribute('data-status-id') ?? undefined,
  events: ['click', 'contextmenu'],
};

interface Application {
  actor?: ValuedActor | null;
}

/** Les fenêtres déjà écoutées : leur élément reste d'un rendu à l'autre, pas son contenu. */
const listened = new WeakSet<HTMLElement>();

/** En phase de capture sur la fenêtre : avant le gestionnaire du système ou de Foundry, qu'on arrête. */
function listen(application: Application, element: HTMLElement, surface: Surface): void {
  if (listened.has(element)) return;
  listened.add(element);
  for (const type of surface.events) {
    element.addEventListener(
      type,
      (event) => {
        const control = (event.target as Element | null)?.closest?.(surface.control);
        const status = control && surface.status(control);
        // Relu à chaque clic : le réglage, et l'acteur de la fenêtre (la palette est réutilisée d'un jeton à l'autre).
        const actor = application.actor;
        if (!status || !isValuedStatus(status) || !actor?.isOwner || !isActive()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        manage(actor, status, { overlay: type === 'contextmenu' }).catch((error: unknown) =>
          logFeatureError(SETTING, error),
        );
      },
      { capture: true },
    );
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
  });
  const hooks = Hooks as unknown as {
    on(name: string, callback: (application: Application, element: HTMLElement) => void): void;
  };
  hooks.on('renderActorSheetV2', (app, element) => listen(app, element, SHEET));
  hooks.on('renderTokenHUD', (app, element) => listen(app, element, HUD));
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Rien à ajouter aux cartes : la fonction agit sur la fiche et le jeton. */
export function onRenderCard(): void {}

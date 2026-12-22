/** Bouton *Afflicted* sur la carte du pouvoir qui le pose (#126). Rien ne se pose sans clic. */
import { MODULE_ID } from '../../constants';
import { listen } from './apply';
import { addAfflictButtons, powerOf, type AfflictingMessage } from './card';

const SETTING = 'afflictedButton';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.afflictedButton': boolean;
  }
}

type On = (hook: string, callback: (...args: never[]) => void) => void;

/** Redessine les cartes affichées qui portent le bouton : il est grisé selon le focus du lanceur. */
function refresh(): void {
  const { messages } = game as unknown as { messages: { get(id: string): object | undefined } };
  const chat = ui.chat as unknown as { updateMessage(message: object): Promise<void> } | undefined;
  const ids = new Set(
    [...document.querySelectorAll('.cac-afflictions')].map(
      (bar) => bar.closest('[data-message-id]')?.getAttribute('data-message-id') ?? '',
    ),
  );
  for (const id of ids) {
    const message = messages.get(id);
    if (message) void chat?.updateMessage(message);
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
  const on = Hooks.on.bind(Hooks) as unknown as On;
  on('updateActor', (_actor: never, changes: { system?: { resources?: { foc?: unknown } } }) => {
    if (isActive() && changes.system?.resources?.foc) refresh();
  });
  Hooks.once('ready', () =>
    listen((messageId) => {
      const { messages } = game as unknown as {
        messages: { get(id: string): AfflictingMessage | undefined };
      };
      const message = messages.get(messageId);
      return message && isActive() ? (powerOf(message)?.caster ?? null) : null;
    }),
  );
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  addAfflictButtons(message as unknown as AfflictingMessage, html);
}

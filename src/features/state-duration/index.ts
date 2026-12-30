/**
 * Fin des états à durée (#141) : le socle les compte (en Foundry 13 depuis sa 1.9.0) mais n'écrit aucune carte. Un
 * message dit la fin. La durée, elle, vient du catalogue du socle : rien ne la choisit ici.
 */
import { followActors, type CardMessage } from '../../cards';
import { onCes } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { addUndoButton, FLAG, onStateChange } from './message';

const SETTING = 'stateDurations';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stateDurations': boolean;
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
  onCes('stateChange', (change) => {
    if (!isActive()) return;
    onStateChange(change).catch((error: unknown) => logFeatureError(SETTING, error));
  });
  followActors([FLAG], isActive);
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  addUndoButton(SETTING, message as unknown as CardMessage, html);
}

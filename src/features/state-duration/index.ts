/**
 * Fin des états à durée (#141), Foundry 14 seulement : le socle n'y compte les durées que là, et n'écrit aucune carte.
 * Un message dit la fin. La durée, elle, vient du catalogue du socle : rien ne la choisit ici.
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

const isV14 = () =>
  ((game as unknown as { release?: { generation: number } }).release?.generation ?? 13) >= 14;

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
  return isV14() && game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  addUndoButton(SETTING, message as unknown as CardMessage, html);
}

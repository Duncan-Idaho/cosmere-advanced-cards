/**
 * Durée des états (#141), Foundry 14 seulement : le socle n'y compte les durées que là. Un bouton choisit la fin sur la
 * carte du pouvoir, un message écrit la fin.
 */
import { followActors } from '../../cards';
import { onCes } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import type { RuleRequest } from '../../ces';
import { addDurationButtons, alreadyPlaced, type PowerMessage } from './card';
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

/** La carte de règle `action.use` de ce pouvoir n'a plus rien à poser. */
export const coversRequest = (request: RuleRequest) =>
  request.rule === 'action.use' && isActive() && alreadyPlaced(request);

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  const card = message as unknown as PowerMessage;
  addDurationButtons(SETTING, card, html);
  addUndoButton(SETTING, card, html);
}

/**
 * États : ce qu'ils changent aux jets (#45). Un seul réglage pour tous (décision de l'humain). Socle : la lecture des
 * états est dans `state.ts`, et leurs effets s'ajoutent dans `rolls.ts`.
 */
import { MODULE_ID } from '../../constants';
import { addRollProvider, showSources, type SourcesMessage } from '../../roll-sources';
import { showDetermined } from './determined';
import { conditionSources } from './rolls';

const SETTING = 'conditions';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.conditions': boolean;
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
  addRollProvider(SETTING, (context) => (isActive() ? conditionSources(context) : []));
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  showSources(SETTING, message as unknown as SourcesMessage, html);
  showDetermined(message, html);
}

/**
 * États : ce qu'ils changent aux jets et aux coûts en focus (#45). Un seul réglage pour tous (décision de l'humain). Socle : la lecture des
 * états est dans `state.ts`, et leurs effets s'ajoutent dans `rolls.ts`
 * et `focused.ts`.
 */
import { MODULE_ID } from '../../constants';
import { addCostRule } from '../../focus-cost';
import { addRollProvider, showSources, type SourcesMessage } from '../../roll-sources';
import { showDetermined } from './determined';
import { focusedCost } from './focused';
import { watchRests } from './rest';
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
  watchRests(isActive);
  addCostRule(SETTING, (...args) => (isActive() ? focusedCost(...args) : null), { last: true });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  showSources(SETTING, message as unknown as SourcesMessage, html);
  showDetermined(message, html);
}

/**
 * États : ce que le socle dit qu'ils changent aux jets et aux coûts en ressources, appliqué ici (#45, #137). Un seul
 * réglage pour tous (décision de l'humain). S'y ajoutent deux règles que le socle ne porte pas : l'opportunité de
 * *Determined* (`determined.ts`) et le bonus d'*Enhanced* dans les formules (`enhanced.ts`).
 */
import { MODULE_ID } from '../../constants';
import { cesCosts } from '../../ces-costs';
import { addCostRule } from '../../focus-cost';
import { addRollProvider, showSources, type SourcesMessage } from '../../roll-sources';
import { isStance, resolvedSources } from '../../roll-sources/ces';
import { showDetermined } from './determined';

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
  // Tout ce qui n'est pas une posture : états, et effets d'un objet ou du MJ.
  addRollProvider(SETTING, (context) =>
    isActive() ? resolvedSources(context, (entry) => !isStance(entry)) : [],
  );
  for (const last of [false, true]) {
    const costs = cesCosts((entry) => !isStance(entry) && !!entry.last === last);
    addCostRule(SETTING, (...args) => (isActive() ? costs(...args) : null), { last });
  }
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  showSources(SETTING, message as unknown as SourcesMessage, html);
  showDetermined(message, html);
}

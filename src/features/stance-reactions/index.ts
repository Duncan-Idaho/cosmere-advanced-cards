/** Boutons de réaction d'Iron et de Vine sur la carte d'attaque (#34). */
import { MODULE_ID } from '../../constants';
import { addReactionButtons } from './card';
import { watchReactions } from './refresh';
import type { ReactionMessage } from './system';

const SETTING = 'stanceReactions';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stanceReactions': boolean;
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
  watchReactions(isActive);
}

/** Sans les postures, pas de réaction de posture. */
export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, 'stances') && game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  addReactionButtons(message as unknown as ReactionMessage, html);
}

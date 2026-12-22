/**
 * *Cheap Shot* (#120) et *Subtle Takedown* (#125) : leur règle relève toujours les enjeux, la case de la fenêtre de jet
 * est cochée d'office. Même `system.id` dans le système et dans le Handbook.
 */
import { MODULE_ID } from '../../constants';
import { addStakesRule } from '../../roll-sources';

const SETTING = 'raiseStakes';
const ACTIONS = ['cheap-shot', 'subtle-takedown'];

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.raiseStakes': boolean;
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
  addStakesRule(
    SETTING,
    (item) => isActive() && item.type === 'action' && ACTIONS.includes(item.system.id ?? ''),
  );
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Rien à ajouter aux cartes : la fonction agit à l'ouverture de la fenêtre de jet. */
export function onRenderCard(): void {}

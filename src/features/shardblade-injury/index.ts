/**
 * Jet de blessure d'une Shardblade (Stormlight Handbook) : un bouton à côté du jet de blessure du système, sur la carte
 * de la chute à 0 santé (`zero-health`). Celui de la fiche est au socle, qui n'expose pas ce jet. Voir `roll.ts`.
 */
import { MODULE_ID } from '../../constants';
import { handbookActive } from './roll';

export { rollShardbladeInjury } from './roll';

const SETTING = 'shardbladeInjury';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.shardbladeInjury': boolean;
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
}

/** Activée, et le Handbook (qui a la table) est là. */
export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING) && handbookActive();
}

/** Rien à ajouter aux cartes : le bouton de la carte à 0 santé est dessiné par `zero-health`. */
export function onRenderCard(): void {}

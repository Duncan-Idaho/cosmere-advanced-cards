/**
 * Soin par la Médecine : ce que rendent l'action « Soigner (Médecine) » du socle, qui exige le rang et laisse le système
 * faire le jet, et l'action de *Field Medicine* du système 3.1.2, qui ne le calcule pas.
 */
import { MODULE_ID } from '../../constants';
import { addCostRule } from '../../focus-cost';
import { addHealButton, type HealMessage } from './card';
import { SYSTEM_ID, type SystemItem } from './system';
import { penalizeSelfTreatment, resuscitationCost } from './use';

const SETTING = 'healActions';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.healActions': boolean;
  }
}

type On = (hook: string, callback: (...args: never[]) => unknown) => void;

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

  addCostRule(SETTING, (...args) => (isActive() ? resuscitationCost(...args) : null));

  const on = Hooks.on.bind(Hooks) as unknown as On;
  on(`${SYSTEM_ID}.preItemRoll`, (roll: never, item: SystemItem) => {
    if (isActive()) penalizeSelfTreatment(roll, item);
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  addHealButton(message as unknown as HealMessage, html);
}

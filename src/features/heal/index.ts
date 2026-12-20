/**
 * Soin par la Médecine : l'action « Soigner (Médecine) » du compendium du module, et le soin que l'action de *Field
 * Medicine* du système 3.1.2 ne calcule pas (foundry-atelier#50).
 */
import { MODULE_ID } from '../../constants';
import { addCostRule } from '../../focus-cost';
import { addHealButton, type HealMessage } from './card';
import { hideUnavailableAction, type ActorSheet } from './sheet';
import { SYSTEM_ID, type SystemItem } from './system';
import {
  checkMedicineRank,
  grantWithBasicActions,
  localizeAction,
  penalizeSelfTreatment,
  resuscitationCost,
} from './use';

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
  on(`${SYSTEM_ID}.preUseItem`, (item: SystemItem, options: object) =>
    isActive() ? checkMedicineRank(item, options) : true,
  );
  on(`${SYSTEM_ID}.preItemRoll`, (roll: never, item: SystemItem) => {
    if (isActive()) penalizeSelfTreatment(roll, item);
  });
  on('renderApplicationV2', (app: ActorSheet) => {
    if (isActive()) hideUnavailableAction(app);
  });
  on('preCreateItem', localizeAction);
  on('createItem', (item: SystemItem, _options: object, userId: string) => {
    if (isActive()) void grantWithBasicActions(item, userId);
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  addHealButton(message as unknown as HealMessage, html);
}

/**
 * Postures : socle des automatisations (#34). La posture courante (`stance.ts`), son icône sur le jeton, sa fin avec
 * le combat, et ce qu'elle change aux jets (`rolls.ts`), dit sur la carte.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { takeTalentStance, type UsedItem } from './activate';
import { showOnCard, type StanceMessage } from './card';
import { endStances, type EndedCombat } from './combat';
import { showStanceIcon } from './icon';
import { registerRollHooks } from './roll-hooks';

export { currentStance, STANCES, type Stance } from './stance';

const SETTING = 'stances';
const END_WITH_COMBAT = 'stancesEndWithCombat';
const ROLLS = 'stancesRolls';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stances': boolean;
    'cosmere-advanced-cards.stancesEndWithCombat': boolean;
    'cosmere-advanced-cards.stancesRolls': boolean;
  }
}

/** Redessine les icônes des jetons à l'écran et le suivi des combats. */
function redrawIcons(): void {
  const { tokens } =
    (globalThis as { canvas?: { tokens?: { placeables?: unknown[] } } }).canvas ?? {};
  for (const token of tokens?.placeables ?? []) {
    (token as { renderFlags: { set(flags: object): void } }).renderFlags.set({
      redrawEffects: true,
    });
  }
  void (globalThis as { ui?: { combat?: { render(): unknown } } }).ui?.combat?.render();
}

function registerToggle(
  setting: typeof SETTING | typeof END_WITH_COMBAT | typeof ROLLS,
  onChange?: () => void,
): void {
  const key = `${MODULE_ID}.settings.${setting}`;
  game.settings!.register(MODULE_ID, setting, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange,
  });
}

export function register(): void {
  registerToggle(SETTING, redrawIcons);
  registerToggle(END_WITH_COMBAT);
  registerToggle(ROLLS);
  registerRollHooks(rollsActive);

  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
    once(name: string, callback: () => void): void;
  };
  // Au `setup`, la classe des acteurs du système est en place dans CONFIG.
  hooks.once('setup', () => {
    showStanceIcon(CONFIG.Actor.documentClass as unknown as { prototype: object }, isActive);
  });
  hooks.on('cosmere-rpg.useItem', (item: UsedItem) => {
    if (!isActive()) return;
    takeTalentStance(item).catch((error: unknown) => logFeatureError(SETTING, error));
  });
  hooks.on('deleteCombat', (combat: EndedCombat) => {
    if (!isActive() || !game.settings!.get(MODULE_ID, END_WITH_COMBAT)) return;
    if (!game.users!.activeGM?.isSelf) return;
    endStances(combat).catch((error: unknown) => logFeatureError(SETTING, error));
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

const rollsActive = () => isActive() && game.settings!.get(MODULE_ID, ROLLS);

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  if (rollsActive()) showOnCard(message as unknown as StanceMessage, html);
}

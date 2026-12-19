/**
 * Postures : socle des automatisations (#34). La posture courante (`stance.ts`), son icône sur le jeton et sa fin avec
 * le combat. Rien à ajouter aux cartes pour l'instant.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { takeTalentStance, type UsedItem } from './activate';
import { endStances, type EndedCombat } from './combat';
import { showStanceIcon } from './icon';

export { currentStance, STANCES, type Stance } from './stance';

const SETTING = 'stances';
const END_WITH_COMBAT = 'stancesEndWithCombat';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stances': boolean;
    'cosmere-advanced-cards.stancesEndWithCombat': boolean;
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
  setting: typeof SETTING | typeof END_WITH_COMBAT,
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

export function onRenderCard(): void {}

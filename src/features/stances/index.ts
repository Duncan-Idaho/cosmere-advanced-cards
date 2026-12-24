/**
 * Postures : socle des automatisations (#34). La posture courante (`stance.ts`), son icône sur le jeton, sa fin avec
 * le combat, ce qu'elle change aux jets (`rolls.ts`), dit sur la carte, les rappels et messages de position
 * (`positions.ts`) et, avec Advanced Encounters, les actions réservées et le passage gratuit (`encounters.ts`).
 */
import { MODULE_ID } from '../../constants';
import { addCostRule } from '../../focus-cost';
import { addRollProvider, showSources, type SourcesMessage } from '../../roll-sources';
import { logFeatureError } from '../log';
import { takeTalentStance, type UsedItem } from './activate';
import { endStances, type EndedCombat } from './combat';
import { addFlurryButton, countsCosts, registerEncounters, type FlurryMessage } from './encounters';
import { showStanceEffect, showStanceIcon } from './icon';
import { registerPositions } from './positions';
import { stanceSources } from './rolls';
import type { StanceActor } from './stance';
import * as vigilant from './vigilant';

export { currentStance, STANCES, type Stance } from './stance';

const SETTING = 'stances';
const END_WITH_COMBAT = 'stancesEndWithCombat';
const ROLLS = 'stancesRolls';
const VIGILANT = 'stancesVigilant';
const STONE_COST = 'stancesStoneCost';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stances': boolean;
    'cosmere-advanced-cards.stancesEndWithCombat': boolean;
    'cosmere-advanced-cards.stancesRolls': boolean;
    'cosmere-advanced-cards.stancesVigilant': boolean;
    'cosmere-advanced-cards.stancesStoneCost': boolean;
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
  setting:
    typeof SETTING | typeof END_WITH_COMBAT | typeof ROLLS | typeof VIGILANT | typeof STONE_COST,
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
  addRollProvider(SETTING, (context) => (rollsActive() ? stanceSources(context) : []));
  registerToggle(VIGILANT);
  registerPositions(isActive, () => stoneActive() && countsCosts() && !!game.combat?.started);
  registerToggle(STONE_COST);
  registerEncounters({
    stances: isActive,
    positions: positionsActive,
    vigilant: vigilantActive,
    stone: stoneActive,
  });

  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
    once(name: string, callback: () => void): void;
  };
  // Au `setup`, la classe des acteurs du système est en place dans CONFIG.
  hooks.once('setup', () => {
    showStanceIcon(CONFIG.Actor.documentClass as unknown as { prototype: object }, isActive);
    const { release } = game as unknown as { release?: { generation: number } };
    if ((release?.generation ?? 13) >= 14) {
      showStanceEffect(
        CONFIG.ActiveEffect.documentClass as unknown as { prototype: object },
        isActive,
      );
    }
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
  registerVigilant(hooks);
}

/** Une erreur est journalisée : l'action et la modification de l'acteur se poursuivent. */
function registerVigilant(hooks: {
  on(name: string, callback: (...args: never[]) => void): void;
}): void {
  const on = <Args extends unknown[]>(name: string, run: (...args: Args) => void): void => {
    hooks.on(name, (...args: never[]) => {
      try {
        if (vigilantActive()) run(...(args as unknown as Args));
      } catch (error) {
        logFeatureError(SETTING, error);
      }
    });
  };
  addCostRule(VIGILANT, (item, actor, consumption) =>
    vigilantActive() ? vigilant.vigilantCost(item, actor, consumption) : null,
  );
  on('preUpdateActor', (actor: StanceActor, changes: object, options: Record<string, unknown>) =>
    vigilant.markLeavingVigilant(actor, changes, options),
  );
  on(
    'updateActor',
    (actor: { name: string | null }, _: object, options: Record<string, unknown>, userId: string) =>
      vigilant.announceFreeChange(actor, options, userId),
  );
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

const rollsActive = () => isActive() && game.settings!.get(MODULE_ID, ROLLS);
const vigilantActive = () => isActive() && game.settings!.get(MODULE_ID, VIGILANT);
const positionsActive = () => isActive() && game.settings!.get(MODULE_ID, 'stancesPositions');
const stoneActive = () => positionsActive() && game.settings!.get(MODULE_ID, STONE_COST);

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  if (rollsActive()) showSources(SETTING, message as unknown as SourcesMessage, html);
  if (positionsActive()) addFlurryButton(message as unknown as FlurryMessage, html);
}

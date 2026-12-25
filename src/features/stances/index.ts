/**
 * Postures : l'icône sur le jeton (`icon.ts`), ce que le socle dit qu'elles changent aux jets et aux coûts, les rappels et
 * messages de position (`positions.ts`) et, avec Advanced Encounters, les actions réservées et le passage gratuit
 * (`encounters.ts`). La prise d'une posture et sa fin sont au socle.
 */
import { MODULE_ID } from '../../constants';
import { cesCosts } from '../../ces-costs';
import { addCostRule } from '../../focus-cost';
import { addRollProvider, showSources, type SourcesMessage } from '../../roll-sources';
import { isStance, resolvedSources } from '../../roll-sources/ces';
import { logFeatureError } from '../log';
import { addFlurryButton, countsCosts, registerEncounters, type FlurryMessage } from './encounters';
import { showStanceEffect, showStanceIcon } from './icon';
import { registerPositions } from './positions';
import type { StanceActor } from './stance';
import * as vigilant from './vigilant';

const SETTING = 'stances';
const ROLLS = 'stancesRolls';
const VIGILANT = 'stancesVigilant';
const STONE_COST = 'stancesStoneCost';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stances': boolean;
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
  setting: typeof SETTING | typeof ROLLS | typeof VIGILANT | typeof STONE_COST,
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
  registerToggle(ROLLS);
  addRollProvider(SETTING, (context) => (rollsActive() ? resolvedSources(context, isStance) : []));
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
  const costs = cesCosts((entry) => isStance(entry));
  addCostRule(VIGILANT, (...args) => (vigilantActive() ? costs(...args) : null));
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

/**
 * Les jets en posture (#37), sur le système 3.1.2 :
 * - au hook d'avant jet (`preSkillRoll`, `preItemRoll`, `preAttackRoll`), on note la posture sur le jet et on enrobe
 *   son évaluation, où tout s'applique : la fenêtre de jet écrase ce qui précède (`d20-roll.ts`, `configureDialog`) ;
 * - fenêtre de jet : elle part de « aucun avantage », on le pose à son affichage ; la fenêtre d'attaque reprend
 *   `options.skillTest.advantageMode`, posé à `preAttackRollConfiguration` ;
 * - sans fenêtre, les dés du jet déjà configuré sont refaits à l'évaluation.
 */
import { logFeatureError } from '../log';
import { showInDialog, type ConfigurationDialog } from './dialog';
import {
  grantsAdvantage,
  lowerOpportunity,
  planAdvantage,
  widensOpportunity,
  type Mode,
} from './roll-rules';
import type { StanceRoll } from './roll-state';
import { currentStance, MODALITY, type StanceActor } from './stance';

interface RollingActor extends StanceActor {
  items: Iterable<{ name: string; system: { id?: string; modality?: string | null } }>;
}

interface RollSource {
  actor?: RollingActor | null;
  system?: { skillTest?: { resolvedSkill?: string | null; opportunity?: number | null } };
}

interface Die {
  number: number;
  modifiers: string[];
  isPlotDie?: boolean;
}

export interface D20 {
  terms: unknown[];
  options: {
    advantageMode?: Mode;
    advantageModePlot?: Mode;
    plotDie?: boolean;
    opportunity?: number | null;
    cacStance?: StanceRoll;
  };
  evaluate(...args: unknown[]): unknown;
  resetFormula(): void;
}

export interface RollConfig {
  actor?: RollingActor | null;
  data: { skill?: { id?: string | null }; context?: string };
  messageData?: { speaker?: unknown };
  cacStance?: StanceRoll;
}

export interface AttackOptions {
  actor?: RollingActor | null;
  skillTest?: {
    skill?: string | null;
    advantageMode?: Mode;
    advantageModePlot?: Mode;
    cacStance?: StanceRoll | undefined;
  };
}

/** Les jets en attente de leur fenêtre, retrouvés par leurs données. */
const pending = new WeakMap<object, StanceRoll>();

/** Ce que la posture de l'acteur fait à ce jet, ou `undefined`. */
function stanceRoll(
  actor: RollingActor | null | undefined,
  skill: string | null | undefined,
  isAttack: boolean,
  threshold: unknown,
): StanceRoll | undefined {
  const stance = actor ? currentStance(actor) : null;
  if (!actor || !stance) return undefined;

  const advantage = grantsAdvantage(stance, skill);
  const opportunity = widensOpportunity(stance, skill, isAttack);
  if (!advantage && !opportunity) return undefined;

  const talent = [...actor.items].find(
    (item) => item.system.id === stance && item.system.modality === MODALITY,
  );
  return {
    stance,
    name: talent?.name ?? stance,
    opportunity: opportunity ? { value: lowerOpportunity(threshold) } : undefined,
    // Le mode du test n'est connu qu'à la fenêtre ou à l'évaluation.
    advantage: advantage ? { outcome: 'applied' } : undefined,
  };
}

function setDie(die: Die, mode: Mode, modifiers: Record<'advantage' | 'disadvantage', string>) {
  die.number = mode === 'none' ? 1 : 2;
  die.modifiers = mode === 'none' ? [] : [modifiers[mode]];
}

/** Refait les dés d'un jet configuré, comme `configureModifiers` du système. */
function applyAdvantage(roll: D20, state: StanceRoll): void {
  const d20 = roll.options.advantageMode ?? 'none';
  const plot = (roll.options.plotDie && roll.options.advantageModePlot) || 'none';
  const plan = planAdvantage(d20, plot);
  state.advantage = { outcome: plan.outcome, die: plan.outcome === 'applied' ? 'd20' : undefined };

  if (plan.d20 !== d20) {
    roll.options.advantageMode = plan.d20;
    setDie(roll.terms[0] as Die, plan.d20, { advantage: 'kh', disadvantage: 'kl' });
  }
  if (plan.plot !== plot) {
    roll.options.advantageModePlot = plan.plot;
    const die = roll.terms.find((term) => (term as Die).isPlotDie) as Die | undefined;
    if (die) setDie(die, plan.plot, { advantage: 'p', disadvantage: 'gmp' });
  }
  roll.resetFormula();
}

/** Après la fenêtre : ne garde que l'avantage que le jet porte vraiment. */
function checkAdvantage(roll: D20, state: StanceRoll): void {
  const advantage = state.advantage;
  if (!advantage) return;
  const { options } = roll;
  const lost =
    (advantage.die === 'd20' && options.advantageMode !== 'advantage') ||
    (advantage.die === 'plot' && (!options.plotDie || options.advantageModePlot !== 'advantage'));
  if (lost) advantage.die = undefined;
  if (advantage.outcome === 'applied' && !advantage.die) state.advantage = undefined;
}

function finalize(roll: D20, state: StanceRoll): void {
  if (state.opportunity && !state.opportunity.off) {
    roll.options.opportunity = state.opportunity.value;
  } else state.opportunity = undefined;

  if (!state.advantage) return;
  if (state.dialog) checkAdvantage(roll, state);
  else applyAdvantage(roll, state);
}

/** `preSkillRoll`, `preItemRoll`, `preAttackRoll`. */
export function onPreRoll(roll: D20, actor: RollingActor | null, config: RollConfig): void {
  // La fenêtre d'attaque a déjà préparé son test.
  const state =
    config.cacStance ??
    stanceRoll(
      actor,
      config.data.skill?.id,
      config.data.context === 'Attack',
      roll.options.opportunity,
    );
  if (!state) return;

  roll.options.cacStance = state;
  if (!state.dialog) pending.set(config.data, state);
  const evaluate = roll.evaluate.bind(roll);
  roll.evaluate = (...args) => {
    try {
      finalize(roll, state);
    } catch (error) {
      logFeatureError('stances', error);
    }
    return evaluate(...args);
  };
}

/** `preAttackRollConfiguration` : la fenêtre d'attaque part de ce qu'on pose ici. */
export function onPreAttackDialog(
  options: AttackOptions,
  item: RollSource,
  actor: RollingActor | null,
): void {
  const test = (options.skillTest ??= {});
  const state = stanceRoll(
    actor,
    test.skill ?? item.system?.skillTest?.resolvedSkill,
    true,
    item.system?.skillTest?.opportunity,
  );
  test.cacStance = state;
  if (!state) return;

  state.dialog = true;
  if (state.advantage) {
    const plan = planAdvantage(test.advantageMode ?? 'none', 'none');
    test.advantageMode = plan.d20;
    state.advantage = {
      outcome: plan.outcome,
      die: plan.outcome === 'applied' ? 'd20' : undefined,
    };
  }
}

/** `renderApplicationV2` : la fenêtre de jet ou d'attaque du système. */
export function onRenderDialog(app: ConfigurationDialog, element: HTMLElement): void {
  if (!element.classList.contains('roll-configuration')) return;
  const test = app.data?.skillTest;
  if (!test) return;

  let state = test.cacStance;
  if (!state) {
    state = pending.get(test.data);
    if (!state) return;
    // Première fois pour ce test : on pose l'avantage, que la fenêtre ignore dans le jet.
    if (!state.dialog) {
      state.dialog = true;
      if (state.advantage) {
        test.advantageMode = 'advantage';
        state.advantage = { outcome: 'applied', die: 'd20' };
      }
    }
  }
  showInDialog(app, element, state);
}

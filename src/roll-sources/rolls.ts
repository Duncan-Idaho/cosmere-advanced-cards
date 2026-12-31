/**
 * Ce que plusieurs sources (une posture, des états) changent à un même jet, sur le système 3.2.1. Point unique : les
 * fonctions y apportent leurs sources (`addRollProvider`), tout se combine ici.
 * - au hook d'avant jet (`preSkillRoll`, `preItemRoll`, `preAttackRoll`), on note les sources sur le jet et on enrobe
 *   son évaluation, où tout s'applique : la fenêtre de jet écrase ce qui précède (`d20-roll.ts`, `configureDialog`) ;
 * - fenêtre de jet : elle part de « aucun avantage », on pose les modes à son affichage ; la fenêtre d'attaque reprend
 *   `options.skillTest.advantageMode`, posé à `preAttackRollConfiguration` ;
 * - sans fenêtre, les dés du jet déjà configuré sont refaits à l'évaluation.
 */
import { MODULE_ID } from '../constants';
import { logFeatureError } from '../features/log';
import { readModes, showInDialog, type ConfigurationDialog } from './dialog';
import { applyAmounts } from './penalty';
import { addDisadvantage, combine, keepPlaced, type Mode, type Modes, type Sense } from './rules';
import { HOOK_SOURCE, type RollOptions, type RollState, type SourceState } from './state';

/** Ce que les fonctions lisent d'un acteur du système. */
export interface RollingActor {
  statuses: Set<string>;
  uuid?: string;
  /** Les jetons de l'acteur sur la scène affichée. */
  getActiveTokens?(linked: boolean, document: boolean): unknown[];
}

export interface RollContext {
  actor: RollingActor;
  skill: string | null | undefined;
  isAttack: boolean;
  /** Le seuil d'opportunité de l'action, si elle en a un. */
  opportunity: number | null | undefined;
  /** L'action jetée ; absente d'un jet de compétence. */
  item?: RollItem | null | undefined;
}

/** Ce que les fonctions lisent d'une action du système : la frappe d'une arme est contenue dans l'arme. */
export interface RollItem {
  system: {
    id?: string;
    attack?: { type?: string };
    damage?: { type?: string | null };
    description?: { value?: string | null };
  };
  parent?: {
    system?: { attack?: { type?: string; range?: { value?: number | null } | null } };
    isTraitActive?(trait: string): boolean;
  } | null;
}

/** Une source d'un jet : son nom et son effet. */
export interface RollSource {
  name: string;
  mode?: Sense | undefined;
  /** Nouveau seuil d'opportunité sur le d20 ; le plus bas des sources vaut. */
  opportunity?: number | undefined;
  /** Clé de traduction d'un message à montrer, qui reçoit `{name}`. */
  message?: string | undefined;
  /** Retranché du résultat du test, qui ne descend pas sous 0. */
  penalty?: number | undefined;
  /** Ajouté au résultat du test. */
  bonus?: number | undefined;
  /** Nouveau seuil de complication sur le d20 ; le plus haut des sources vaut. */
  complication?: number | undefined;
  /** *Determined* : l'acteur (uuid) à qui la carte offre une opportunité. */
  determined?: string | undefined;
  /** Un avantage gardé par un acteur (uuid), que ce jet dépense. */
  held?: { actor: string; id: string } | undefined;
  /** Les cibles en cause, que le message reçoit par `{targets}`. */
  targets?: string | undefined;
  /** La carte dit le premier d20 lancé : le désavantage ne vaut que pour une partie des cibles. */
  firstDie?: boolean | undefined;
}

export type RollProvider = (context: RollContext) => RollSource[];

interface ItemSource {
  actor?: RollingActor | null;
  system?: { skillTest?: { resolvedSkill?: string | null; opportunity?: number | null } };
  parent?: RollItem['parent'];
}

interface DieTerm {
  number: number;
  modifiers: string[];
  isPlotDie?: boolean;
}

export interface D20 {
  terms: unknown[];
  options: RollOptions & {
    advantageMode?: Mode;
    advantageModePlot?: Mode;
    plotDie?: boolean;
    opportunity?: number | null;
    complication?: number | null;
  };
  evaluate(...args: unknown[]): unknown;
  resetFormula(): void;
}

export interface RollConfig {
  actor?: RollingActor | null;
  data: { skill?: { id?: string | null }; context?: string };
  messageData?: { speaker?: unknown };
  /** Posé par la fenêtre d'attaque ; `null` : aucune source. */
  cacSources?: RollState | null;
}

export interface AttackOptions {
  actor?: RollingActor | null;
  skillTest?: {
    skill?: string | null;
    advantageMode?: Mode;
    plotDie?: boolean;
    cacSources?: RollState | null;
  };
}

const providers = new Map<string, RollProvider>();

/** Émis quand les sources d'un jet sont rassemblées : `(context, sources)`, la liste peut être changée. */
export const COLLECT_HOOK = `${MODULE_ID}.collectRollSources`;

/** Une source rassemblée, avec la fonction ou le module qui l'apporte. */
export type CollectedSource = RollSource & { from: string };

/** Les jets en attente de leur fenêtre, retrouvés par leurs données. */
const pending = new WeakMap<object, RollState>();

/** Les sources se suivent dans l'ordre d'inscription des fonctions. */
export function addRollProvider(name: string, provider: RollProvider): void {
  providers.set(name, provider);
}

const finite = (value: unknown): value is number => Number.isFinite(value);

/** La forme attendue d'une source : celles d'un autre module ne sont pas sûres. */
function toState(source: CollectedSource): SourceState {
  const { from, name, mode, opportunity, message, penalty, determined, held } = source;
  const { bonus, complication, targets, firstDie } = source;
  if (typeof name !== 'string' || !name) throw new TypeError('source de jet sans nom');
  return {
    from,
    name,
    // Le mode du test n'est connu qu'à la fenêtre ou à l'évaluation, où `combine` décide.
    effect:
      mode === 'advantage' || mode === 'disadvantage' ? { mode, outcome: 'applied' } : undefined,
    opportunity: finite(opportunity) ? { value: opportunity } : undefined,
    message: typeof message === 'string' ? message : undefined,
    penalty: finite(penalty) && penalty > 0 ? { value: penalty } : undefined,
    bonus: finite(bonus) && bonus > 0 ? { value: bonus } : undefined,
    complication: finite(complication) ? { value: complication } : undefined,
    determined,
    held,
    targets: typeof targets === 'string' ? targets : undefined,
    firstDie: firstDie === true || undefined,
  };
}

/** Passe la liste aux écouteurs ; ce qu'ils ajoutent est marqué comme venant du hook. */
function callCollectHook(context: RollContext, collected: CollectedSource[]): CollectedSource[] {
  const own = new Map(collected.map((source) => [source, source.from]));
  const list = [...collected];
  try {
    const hooks = Hooks as unknown as { callAll?(name: string, ...args: unknown[]): unknown };
    hooks.callAll?.(COLLECT_HOOK, context, list);
  } catch (error) {
    logFeatureError('rollSources', error);
  }
  return list.map((source) =>
    source && typeof source === 'object'
      ? Object.assign(source, { from: own.get(source) ?? HOOK_SOURCE })
      : source,
  );
}

/** Les sources du jet, ou `null` : l'erreur d'une fonction n'écarte pas celles des autres. */
function collect(
  actor: RollingActor | null,
  context: Omit<RollContext, 'actor'>,
): RollState | null {
  if (!actor) return null;
  const full = { ...context, actor };
  const collected: CollectedSource[] = [];
  for (const [from, provider] of providers) {
    try {
      for (const source of provider(full)) collected.push({ ...source, from });
    } catch (error) {
      logFeatureError(from, error);
    }
  }
  const sources: SourceState[] = [];
  for (const source of callCollectHook(full, collected)) {
    try {
      sources.push(toState(source));
    } catch (error) {
      logFeatureError('rollSources', error);
    }
  }
  return sources.length ? { sources } : null;
}

const modesOf = ({ options }: D20): Modes => ({
  d20: options.advantageMode ?? 'none',
  plot: (options.plotDie && options.advantageModePlot) || 'none',
  damage: [],
});

function setDie(die: DieTerm, mode: Mode, modifiers: Record<Sense, string>): void {
  die.number = mode === 'none' ? 1 : 2;
  die.modifiers = mode === 'none' ? [] : [modifiers[mode]];
}

/** Refait les dés d'un jet configuré, comme `configureModifiers` du système. */
function setModes(roll: D20, { d20, plot }: Modes): void {
  const current = modesOf(roll);
  if (d20 !== current.d20) {
    roll.options.advantageMode = d20;
    setDie(roll.terms[0] as DieTerm, d20, { advantage: 'kh', disadvantage: 'kl' });
  }
  if (plot !== current.plot) {
    roll.options.advantageModePlot = plot;
    const die = roll.terms.find((term) => (term as DieTerm).isPlotDie) as DieTerm | undefined;
    if (die) setDie(die, plot, { advantage: 'p', disadvantage: 'gmp' });
  }
  roll.resetFormula();
}

function finalize(roll: D20, state: RollState): void {
  const thresholds: number[] = [];
  const complications: number[] = [];
  for (const source of state.sources) {
    if (source.opportunity?.off) source.opportunity = undefined;
    if (source.opportunity) thresholds.push(source.opportunity.value);
    if (source.complication?.off) source.complication = undefined;
    if (source.complication) complications.push(source.complication.value);
  }
  if (thresholds.length) roll.options.opportunity = Math.min(...thresholds);
  if (complications.length) {
    roll.options.complication = Math.max(roll.options.complication ?? 1, ...complications);
  }
  applyAmounts(roll, state.sources);

  if (!state.sources.some(({ effect }) => effect)) return;
  const modes = modesOf(roll);
  if (state.dialog) keepPlaced(state, modes.d20, modes.plot);
  else setModes(roll, combine(state, modes));
}

/** `preSkillRoll`, `preItemRoll`, `preAttackRoll`. */
export function onPreRoll(
  roll: D20,
  actor: RollingActor | null,
  config: RollConfig,
  item?: RollItem,
): void {
  // La fenêtre d'attaque a déjà préparé son test.
  const state =
    config.cacSources !== undefined
      ? config.cacSources
      : collect(actor, {
          skill: config.data.skill?.id,
          isAttack: config.data.context === 'Attack',
          opportunity: roll.options.opportunity,
          item,
        });
  if (!state) return;

  roll.options.cacSources = state;
  if (!state.dialog) pending.set(config.data, state);
  const evaluate = roll.evaluate.bind(roll);
  roll.evaluate = (...args) => {
    try {
      finalize(roll, state);
    } catch (error) {
      logFeatureError('rollSources', error);
    }
    return evaluate(...args);
  };
}

/** `preAttackRollConfiguration` : la fenêtre d'attaque part de ce qu'on pose ici. */
export function onPreAttackDialog(
  options: AttackOptions,
  item: ItemSource,
  actor: RollingActor | null,
): void {
  const test = (options.skillTest ??= {});
  const { resolvedSkill, opportunity } = item.system?.skillTest ?? {};
  const skill = test.skill ?? resolvedSkill;
  const state = collect(actor, {
    skill,
    isAttack: true,
    opportunity,
    item: item as unknown as RollItem,
  });
  test.cacSources = state;
  if (!state) return;

  state.dialog = true;
  const modes: Modes = { d20: test.advantageMode ?? 'none', plot: 'none', damage: [] };
  test.advantageMode = combine(state, modes).d20;
}

/** `renderApplicationV2` : la fenêtre de jet ou d'attaque du système. */
export function onRenderDialog(app: ConfigurationDialog, element: HTMLElement): void {
  if (!element.classList.contains('roll-configuration')) return;
  const test = app.data?.skillTest;
  if (!test) return;

  const state = test.cacSources ?? pending.get(test.data);
  if (!state) return;
  let modes = readModes(app);
  // Première fois pour ce test : on pose les modes, que la fenêtre ignore dans le jet.
  if (!state.dialog) {
    state.dialog = true;
    modes = combine(state, modes);
  }
  showInDialog(app, element, state, modes);
}

/**
 * Ajoute un désavantage au moment de l'évaluation. Si les sources sont déjà posées, ce qu'en dit la carte suit.
 */
export function imposeDisadvantage(roll: D20): void {
  setModes(roll, addDisadvantage(roll.options.cacSources ?? { sources: [] }, modesOf(roll)));
}

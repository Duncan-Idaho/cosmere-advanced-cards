/** Combinaison des avantages et désavantages de plusieurs sources sur un même jet : règles seules, sans Foundry. */
export type Sense = 'advantage' | 'disadvantage';
export type Mode = 'none' | Sense;
export type Die = 'd20' | 'plot' | 'damage';

/**
 * `applied` : posé ; `elsewhere` : le d20 en avait déjà un du même sens, au joueur de choisir un autre dé ;
 * `cancelled` : annulé avec un effet de sens contraire.
 */
export type Outcome = 'applied' | 'elsewhere' | 'cancelled';

/** L'avantage ou le désavantage d'une source. */
export interface Effect {
  mode: Sense;
  outcome: Outcome;
  /** Le dé qui le porte ; absent si le joueur l'a retiré ou pas encore posé. */
  die?: Die | undefined;
}

export interface Modes {
  d20: Mode;
  plot: Mode;
  /** Les dés de dégâts de la fenêtre d'attaque. */
  damage: Mode[];
}

export interface Combination {
  sources: { effect?: Effect | undefined }[];
  /** Le d20 portait déjà, sans les sources, le mode de celles qui restent. */
  taken?: boolean;
}

/** Les dés dont un mode s'annule avec une source, dans l'ordre. */
const TEST_DICE = ['d20', 'plot'] as const;

const opposite = (mode: Sense): Sense => (mode === 'advantage' ? 'disadvantage' : 'advantage');
const copy = (modes: Modes): Modes => ({ ...modes, damage: [...modes.damage] });

function cancel(effect: Effect): void {
  effect.outcome = 'cancelled';
  effect.die = undefined;
}

/** Les effets que rien n'a annulés ; après `combine`, ils ont tous le même sens. */
const remaining = ({ sources }: Combination): Effect[] =>
  sources.flatMap(({ effect }) => (effect && effect.outcome !== 'cancelled' ? [effect] : []));

const unplaced = (effects: Effect[]) =>
  effects.find((effect) => effect.outcome === 'elsewhere' && !effect.die);
const placedOn = (effects: Effect[], die: Die) => effects.find((effect) => effect.die === die);
const lastPlaced = (effects: Effect[]) => effects.filter((effect) => effect.die).at(-1);

/** Annule un effet et libère le dé qui le portait. */
function release(effect: Effect, modes: Modes): void {
  if (effect.die === 'damage') {
    const index = modes.damage.indexOf(effect.mode);
    if (index >= 0) modes.damage[index] = 'none';
  } else if (effect.die) modes[effect.die] = 'none';
  cancel(effect);
}

/**
 * Pose les sources sur un jet dont les dés ont déjà un mode. Un avantage et un désavantage s'annulent un pour un : les
 * sources entre elles d'abord, puis avec les modes du jet. De ce qui reste, un seul va sur le d20.
 */
export function combine(state: Combination, modes: Modes): Modes {
  const next = copy(modes);
  const left: Effect[] = [];
  for (const { effect } of state.sources) {
    if (!effect) continue;
    const rival = left.findIndex(({ mode }) => mode !== effect.mode);
    if (rival < 0) left.push(effect);
    else {
      cancel(effect);
      cancel(left.splice(rival, 1)[0]!);
    }
  }

  state.taken = false;
  for (const effect of left) {
    const rival = TEST_DICE.find((die) => next[die] === opposite(effect.mode));
    if (rival) {
      next[rival] = 'none';
      cancel(effect);
    } else if (next.d20 === 'none') {
      next.d20 = effect.mode;
      effect.outcome = 'applied';
      effect.die = 'd20';
    } else {
      effect.outcome = 'elsewhere';
      effect.die = undefined;
      state.taken ||= !placedOn(left, 'd20');
    }
  }
  return next;
}

/**
 * Après un clic du joueur dans la fenêtre (`before` puis `after`) : un mode contraire qu'il vient de poser s'annule
 * avec une source, et on suit les dés qui portent les autres. Ce qu'il retire n'est pas reposé.
 */
export function followClick(state: Combination, before: Modes, after: Modes): Modes {
  const next = copy(after);
  for (const die of TEST_DICE) {
    const effects = remaining(state);
    const mode = next[die];
    if (mode === 'none' || mode === before[die] || mode === effects[0]?.mode) continue;
    const rival = placedOn(effects, die) ?? unplaced(effects) ?? lastPlaced(effects);
    if (!rival) continue;
    release(rival, next);
    next[die] = 'none';
  }

  const effects = remaining(state);
  const mode = effects[0]?.mode;
  if (!mode) return next;
  if (next.d20 !== mode) state.taken = false;

  const free: Record<Die, number> = {
    d20: next.d20 === mode && !state.taken ? 1 : 0,
    plot: next.plot === mode ? 1 : 0,
    damage: next.damage.filter((die) => die === mode).length,
  };
  for (const effect of effects) {
    if (!effect.die) continue;
    if (free[effect.die]) free[effect.die]--;
    else effect.die = undefined;
  }
  for (const effect of effects) {
    if (effect.die) continue;
    effect.die = (['d20', 'plot', 'damage'] as const).find((die) => free[die]);
    if (effect.die) free[effect.die]--;
  }
  return next;
}

/** Ajoute à un jet déjà combiné un désavantage que le joueur ne choisit pas (se soigner soi-même). */
export function addDisadvantage(state: Combination, modes: Modes): Modes {
  const next = copy(modes);
  const effects = remaining(state);
  const advantages = effects.filter(({ mode }) => mode === 'advantage');
  const rival = unplaced(advantages) ?? placedOn(advantages, 'd20') ?? lastPlaced(advantages);
  if (rival) release(rival, next);
  else if (next.d20 === 'advantage') next.d20 = 'none';
  else {
    // Il prend le d20 ; la source qui le tenait reste à placer.
    const holder = placedOn(effects, 'd20');
    if (holder) {
      holder.outcome = 'elsewhere';
      holder.die = undefined;
    }
    next.d20 = 'disadvantage';
  }
  return next;
}

/** Après la fenêtre : ne garde que ce que le jet porte vraiment, ou qui reste à placer. */
export function keepPlaced(state: Combination, d20: Mode, plot: Mode): void {
  const modes = { d20, plot };
  for (const source of state.sources) {
    const { effect } = source;
    if (!effect || effect.outcome === 'cancelled') continue;
    if (effect.die && effect.die !== 'damage' && modes[effect.die] !== effect.mode) {
      effect.die = undefined;
    }
    // Sans dé, seul reste un effet que le d20 ne pouvait pas prendre.
    const invited = effect.outcome === 'elsewhere' && d20 === effect.mode;
    if (!effect.die && !invited) source.effect = undefined;
  }
}

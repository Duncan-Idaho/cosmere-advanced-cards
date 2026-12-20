// Doublures du jet et des fenêtres du système, pour les tests des sources des jets (jsdom).
import { vi } from 'vitest';
import type { Mode } from '../src/roll-sources/rules';
import type { RollState } from '../src/roll-sources/state';

interface Die {
  number: number;
  modifiers: string[];
  isPlotDie?: boolean;
}

/** Un jet configuré, comme `D20Roll` après `configureModifiers`. */
export function fakeRoll(options: Record<string, unknown> = {}) {
  const die = (mode: unknown, high: string, low: string, plot = false): Die => ({
    number: mode === 'advantage' || mode === 'disadvantage' ? 2 : 1,
    modifiers: mode === 'advantage' ? [high] : mode === 'disadvantage' ? [low] : [],
    isPlotDie: plot,
  });
  const terms = [die(options.advantageMode, 'kh', 'kl')];
  if (options.plotDie) terms.push(die(options.advantageModePlot, 'p', 'gmp', true));
  const evaluate = vi.fn();
  return {
    terms,
    options: { ...options } as {
      advantageMode?: Mode;
      advantageModePlot?: Mode;
      plotDie?: boolean;
      opportunity?: number;
      cacSources?: RollState;
    },
    evaluate,
    resetFormula: vi.fn(),
    evaluated: evaluate,
  };
}

export type Roll = ReturnType<typeof fakeRoll>;

export interface DialogOptions {
  plot?: boolean;
  damage?: number;
  test?: object;
}

/** La fenêtre du système : des dés par fieldset, dont le clic change le mode avant nos gestionnaires. */
export function openDialog(
  hooks: Map<string, (...args: unknown[]) => unknown>,
  data: object,
  { plot = false, damage = 0, test = {} }: DialogOptions = {},
) {
  const app = {
    data: {
      skillTest: { data, advantageMode: 'none' as Mode, ...test } as {
        data: object;
        advantageMode: Mode;
        cacSources?: RollState;
      },
      plotDie: { advantageMode: 'none' as Mode },
      damageRoll: {
        dice: Array.from({ length: damage }, () => ({ advantageMode: 'none' as Mode })),
      },
    },
  };
  const element = document.createElement('dialog');
  element.className = 'dialog roll-configuration';
  element.innerHTML = '<form><fieldset></fieldset></form>';
  const fieldset = element.querySelector('fieldset')!;

  const next = (mode: Mode, left: boolean): Mode => {
    const wanted = left ? 'advantage' : 'disadvantage';
    if (mode === wanted) return 'none';
    return wanted;
  };
  const addDie = (kind: string, get: () => Mode, set: (mode: Mode) => void, index = 0) => {
    const zone = document.createElement('div');
    zone.className = `roll-config ${kind}`;
    zone.innerHTML = `<div class="dice-rolls"><div class="roll die" data-index="${index}"></div></div>`;
    fieldset.append(zone);
    const die = zone.querySelector<HTMLElement>('.die')!;
    die.addEventListener('mousedown', (event) => set(next(get(), event.button === 0)));
    return die;
  };
  const d20 = addDie(
    'test',
    () => app.data.skillTest.advantageMode,
    (mode) => (app.data.skillTest.advantageMode = mode),
  );
  const plotDie = plot
    ? addDie(
        'plot',
        () => app.data.plotDie.advantageMode,
        (mode) => (app.data.plotDie.advantageMode = mode),
      )
    : null;
  const damageDice = app.data.damageRoll.dice.map((die, index) =>
    addDie(
      'damage',
      () => die.advantageMode,
      (mode) => (die.advantageMode = mode),
      index,
    ),
  );
  hooks.get('renderApplicationV2')!(app, element);

  const click = (die: HTMLElement, button = 0) =>
    die.dispatchEvent(new MouseEvent('mousedown', { button }));
  return {
    app,
    element,
    d20,
    plotDie,
    damageDice,
    left: (die: HTMLElement) => click(die),
    right: (die: HTMLElement) => click(die, 2),
    note: () => element.querySelector('.cac-roll-note')?.textContent ?? '',
    /** `configureDialog` : le résultat de la fenêtre écrase les options du jet. */
    submit(roll: Roll, raiseStakes = plot) {
      roll.options.advantageMode = app.data.skillTest.advantageMode;
      roll.options.advantageModePlot = app.data.plotDie.advantageMode;
      roll.options.plotDie = raiseStakes;
      roll.evaluate();
    },
  };
}

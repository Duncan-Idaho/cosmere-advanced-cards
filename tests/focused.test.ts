// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import * as conditions from '../src/features/conditions';
import * as offhand from '../src/features/offhand-strike';
import * as stances from '../src/features/stances';
import { registerFocusCost } from '../src/focus-cost';
import { cesDouble } from './ces-double';

type Callback = (...args: unknown[]) => unknown;

let values: Map<string, unknown>;
let on: Map<string, Callback>;

beforeEach(() => {
  values = new Map();
  on = new Map();
  const defaults = new Map<string, unknown>();
  vi.stubGlobal('game', {
    i18n: {
      format: (key: string, data: { name: string }) => `${key.split('.').at(-1)} ${data.name}`,
      localize: (key: string) => key,
    },
    modules: cesDouble().modules,
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        defaults.set(key, data.default),
      get: (_: string, key: string) => values.get(key) ?? defaults.get(key),
    },
  });
  vi.stubGlobal('CONFIG', {});
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: Callback) => on.set(name, callback),
    once: () => {},
  });
  // Les états s'inscrivent avant la main secondaire, comme dans le registre : leur règle passe quand même après.
  stances.register();
  conditions.register();
  offhand.register();
  registerFocusCost();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

class Entry {
  type = 'resource';
  resource = 'foc';
  value: { min: number; max: number; actual?: number } = { min: 1, max: 1 };
  constructor(data: object = {}) {
    Object.assign(this, structuredClone(data));
  }
  clone(data: object = {}) {
    return new Entry({ ...this, ...data });
  }
}

const cost = (min: number, max = min, resource = 'foc') =>
  new Entry({ resource, value: { min, max } });

const actor = (focused = true, mode?: string) => ({
  uuid: 'Actor.kal',
  name: 'Kal',
  statuses: new Set(focused ? ['focused'] : []),
  stance: mode,
});

function action(consumption: Entry[], who = actor(), id = 'brace') {
  return { actor: who, system: { id, activation: { consumption } } };
}

function strike(trait: boolean) {
  return {
    isStrikeAction: true,
    actor: actor(),
    parent: {
      actor: {},
      system: { equipped: true, equip: { hand: 'off_hand', hold: 'one_handed' } },
      isTraitActive: () => trait,
    },
    system: {
      id: 'strike-knife',
      activation: { consumption: [] as Entry[] },
      schema: {
        getField: () => ({ element: { constructor: { getModelForType: () => Entry } } }),
      },
    },
  };
}

/** La fenêtre du système : coûts copiés à l'ouverture, montant au minimum. */
function open(item: ReturnType<typeof action> | ReturnType<typeof strike>) {
  on.get('cosmere-rpg.preUseItem')!(item, {});
  const consumeData = item.system.activation.consumption.map((entry) => {
    const clone = entry.clone();
    clone.value = { ...clone.value, actual: clone.value.min };
    return clone;
  });
  const element = document.createElement('dialog');
  element.innerHTML = '<form></form>';
  on.get('renderItemConsumeDialog')!({ item, consumeData }, element);
  return {
    costs: consumeData.map(({ value }) => [value.min, value.max, value.actual]),
    notes: [...element.querySelectorAll('.cac-cost-note')].map((note) => note.textContent),
  };
}

describe('Focused : coût en focus', () => {
  it('coût simple : 1 de moins, avec la raison ; l’objet reste tel quel', async () => {
    const item = action([cost(2)]);
    const original = item.system.activation.consumption;
    expect(open(item)).toEqual({ costs: [[1, 1, 1]], notes: ['less Kal'] });
    await new Promise((resolve) => setTimeout(resolve));
    expect(item.system.activation.consumption).toBe(original);
    expect(original[0]!.value).toEqual({ min: 2, max: 2 });
  });

  it('coût ramené à 0', () => {
    expect(open(action([cost(1)]))).toEqual({ costs: [[0, 0, 0]], notes: ['less Kal'] });
  });

  it('une seule réduction, sur le focus seulement', () => {
    const list = [cost(1, 1, 'inv'), cost(0), cost(2), cost(1)];
    expect(open(action(list)).costs).toEqual([
      [1, 1, 1],
      [0, 0, 0],
      [1, 1, 1],
      [1, 1, 1],
    ]);
  });

  it('se cumule avec Vigilant', () => {
    const item = action([cost(3)], actor(true, 'vigilant-stance'), 'dodge');
    expect(open(item)).toEqual({ costs: [[1, 1, 1]], notes: ['less Kal', 'less Kal'] });
  });

  it('avec Vigilant, ne descend pas sous 0', () => {
    const item = action([cost(1)], actor(true, 'vigilant-stance'), 'dodge');
    expect(open(item)).toEqual({ costs: [[0, 0, 0]], notes: ['less Kal'] });
  });

  it.each([
    [false, [0, 1, 1]],
    [true, [0, 1, 0]],
  ])('réduit le coût de la main secondaire (trait Offhand : %s)', (trait, expected) => {
    const { costs, notes } = open(strike(trait));
    expect(costs).toEqual([expected]);
    expect(notes).toHaveLength(2);
    expect(notes[1]).toBe('less Kal');
  });

  it.each([
    [cost(1, 3), [0, 2, 0]],
    [cost(2, -1), [1, -1, 1]],
    [cost(0, -1), [0, -1, 0]],
  ])('montant au choix du joueur : bornes réduites, et la raison le dit', (entry, expected) => {
    expect(open(action([entry]))).toEqual({ costs: [expected], notes: ['lessChoice Kal'] });
  });

  it.each([
    ['sans coût', []],
    ['coût à 0', [cost(0)]],
    ['autre ressource', [cost(1, 1, 'inv')]],
  ])('action sans focus : %s', (_, list) => {
    expect(open(action(list)).notes).toEqual([]);
  });

  it('personnage sans l’état : coût normal', () => {
    expect(open(action([cost(1)], actor(false)))).toEqual({ costs: [[1, 1, 1]], notes: [] });
  });

  it('réglage coupé : coût normal', () => {
    values.set('conditions', false);
    expect(open(action([cost(1)]))).toEqual({ costs: [[1, 1, 1]], notes: [] });
  });

  it('textes présents dans les deux langues', () => {
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of ['less', 'lessChoice', 'more', 'moreChoice']) {
        const value = lang[`cosmere-advanced-cards.costs.${key}`];
        for (const name of ['{name}', '{source}', '{amount}', '{resource}']) {
          expect(value).toContain(name);
        }
      }
    }
  });
});

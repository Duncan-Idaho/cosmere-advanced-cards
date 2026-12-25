// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import * as stances from '../src/features/stances';
import { registerFocusCost } from '../src/focus-cost';
import { cesDouble } from './ces-double';

type Callback = (...args: unknown[]) => unknown;

let values: Map<string, unknown>;
let on: Map<string, Callback>;
let create: ReturnType<typeof vi.fn>;

beforeEach(() => {
  values = new Map();
  on = new Map();
  create = vi.fn(async () => {});
  const defaults = new Map<string, unknown>();
  vi.stubGlobal('game', {
    user: { id: 'moi' },
    i18n: {
      format: (key: string, data: { name: string }) => `${key} ${data.name}`,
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
  vi.stubGlobal('foundry', { utils: { escapeHTML: (text: string) => text } });
  vi.stubGlobal('ChatMessage', { create, getSpeaker: () => ({ alias: 'Kal' }) });
  stances.register();
  registerFocusCost();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Consumption {
  type: string;
  resource: string;
  value: { min: number; max: number };
  clone(data: { value: Consumption['value'] }): Consumption;
}

function consumption(min = 1, max = min, resource = 'foc'): Consumption {
  return {
    type: 'resource',
    resource,
    value: { min, max },
    clone: ({ value }) => consumption(value.min, value.max, resource),
  };
}

const actor = (stance?: string) => ({ uuid: 'Actor.kal', name: 'Kal', stance });

function action(id: string, list = [consumption()], mode: string | undefined = 'vigilant-stance') {
  return { actor: actor(mode), system: { id, activation: { consumption: list } } };
}

const use = (item: ReturnType<typeof action>, options: object = {}) =>
  on.get('cosmere-rpg.preUseItem')!(item, options);

const costs = (item: ReturnType<typeof action>) =>
  item.system.activation.consumption.map(({ value }) => [value.min, value.max]);

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('Vigilant : coût en focus', () => {
  it.each(['dodge', 'reactive_strike'])(
    'réduit %s le temps de la fenêtre de consommation, puis rend l’objet tel quel',
    async (id) => {
      const item = action(id);
      const original = item.system.activation.consumption;
      expect(use(item)).toBeUndefined();
      expect(costs(item)).toEqual([[0, 0]]);
      await settle();
      expect(item.system.activation.consumption).toBe(original);
      expect(costs(item)).toEqual([[1, 1]]);
    },
  );

  it('ne réduit que le focus, d’un point, et laisse un maximum libre', () => {
    const item = action('dodge', [consumption(1, 1, 'inv'), consumption(2, -1), consumption(1)]);
    use(item);
    expect(costs(item)).toEqual([
      [1, 1],
      [1, -1],
      [1, 1],
    ]);
  });

  it('prend l’acteur des options avant celui de l’objet', () => {
    const item = action('dodge', [consumption()], 'flamestance');
    use(item, { actor: actor('vigilant-stance') });
    expect(costs(item)).toEqual([[0, 0]]);
  });

  it.each([
    ['autre posture', () => action('dodge', [consumption()], 'flamestance')],
    ['aucune posture', () => action('dodge', [consumption()], 'end-stance')],
    ['autre action', () => action('brace')],
    ['ancien identifiant à tiret', () => action('reactive-strike')],
  ])('coût normal : %s', (_, make) => {
    const item = make();
    use(item);
    expect(costs(item)).toEqual([[1, 1]]);
  });

  it.each(['stances', 'stancesVigilant'])('coût normal : réglage %s coupé', (setting) => {
    values.set(setting, false);
    const item = action('dodge');
    use(item);
    expect(costs(item)).toEqual([[1, 1]]);
  });

  it('la fenêtre dit la raison, une seule fois, quand le coût est réduit', () => {
    const element = document.createElement('dialog');
    element.innerHTML = '<form></form>';
    const item = action('dodge');
    use(item);
    const dialog = { item, consumeData: [consumption(0)] };
    on.get('renderItemConsumeDialog')!(dialog, element);
    on.get('renderItemConsumeDialog')!(dialog, element);
    const notes = element.querySelectorAll('form .cac-cost-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toBe('cosmere-advanced-cards.costs.less Kal');
  });

  it('la fenêtre au coût normal ne dit rien, même après un usage réduit', () => {
    const element = document.createElement('dialog');
    element.innerHTML = '<form></form>';
    const item = action('dodge');
    use(item);
    use(item, { actor: actor('flamestance') });
    on.get('renderItemConsumeDialog')!({ item, consumeData: [consumption()] }, element);
    expect(element.querySelector('.cac-cost-note')).toBeNull();
  });
});

describe('Vigilant : changement de posture gratuit', () => {
  async function change(from: string | undefined, to: string | undefined, userId = 'moi') {
    const subject = actor(from);
    const changes = to === undefined ? {} : { flags: { 'cosmere-rpg': { mode: { stance: to } } } };
    const options = {};
    on.get('preUpdateActor')!(subject, changes, options);
    on.get('updateActor')!(subject, changes, options, userId);
    await settle();
  }

  it('le dit en quittant Vigilant pour une autre posture', async () => {
    await change('vigilant-stance', 'flamestance');
    expect(create.mock.calls).toEqual([
      [
        {
          speaker: { alias: 'Kal' },
          content: '<p>cosmere-advanced-cards.stances.vigilant.freeChange Kal</p>',
        },
      ],
    ]);
  });

  it.each([
    ['vers End Stance', 'vigilant-stance', 'end-stance'],
    ['Vigilant repris', 'vigilant-stance', 'vigilant-stance'],
    ['depuis une autre posture', 'flamestance', 'ironstance'],
    ['vers Vigilant', undefined, 'vigilant-stance'],
    ['autre modification', 'vigilant-stance', undefined],
  ])('ne dit rien : %s', async (_, from, to) => {
    await change(from, to);
    expect(create).not.toHaveBeenCalled();
  });

  it('un seul client publie : celui qui change la posture', async () => {
    await change('vigilant-stance', 'flamestance', 'autre');
    expect(create).not.toHaveBeenCalled();
  });

  it('réglage coupé : rien', async () => {
    values.set('stancesVigilant', false);
    await change('vigilant-stance', 'flamestance');
    expect(create).not.toHaveBeenCalled();
  });

  it('textes présents dans les deux langues', () => {
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of ['freeChange']) {
        expect(lang[`cosmere-advanced-cards.stances.vigilant.${key}`]).toContain('{name}');
      }
    }
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import * as offhand from '../src/features/offhand-strike';
import { registerFocusCost } from '../src/focus-cost';

type Callback = (...args: unknown[]) => unknown;

let values: Map<string, unknown>;
let on: Map<string, Callback>;

beforeEach(() => {
  values = new Map();
  on = new Map();
  const defaults = new Map<string, unknown>();
  vi.stubGlobal('game', {
    i18n: {
      format: (key: string, data: { name: string; amount: string }) =>
        `${key} ${data.name} ${data.amount}`,
    },
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        defaults.set(key, data.default),
      get: (_: string, key: string) => values.get(key) ?? defaults.get(key),
    },
  });
  vi.stubGlobal('Hooks', { on: (name: string, callback: Callback) => on.set(name, callback) });
  offhand.register();
  registerFocusCost();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

class Model {
  type = '';
  resource = '';
  value = { min: 0, max: 0, actual: 0 };
  matchDocument: unknown;
  constructor(data: object) {
    Object.assign(this, structuredClone(data));
  }
  clone() {
    return new Model(this);
  }
}

interface Options {
  hand?: string;
  hold?: string;
  equipped?: boolean;
  trait?: boolean;
  isStrike?: boolean;
  owned?: boolean;
  consumption?: Model[] | undefined;
}

function strike({
  hand = 'off_hand',
  hold = 'one_handed',
  equipped = true,
  trait = false,
  isStrike = true,
  owned = true,
  consumption = [],
}: Options = {}) {
  return {
    isStrikeAction: isStrike,
    actor: { name: 'Kal' },
    parent: {
      actor: owned ? {} : null,
      system: { equipped, equip: { hand, hold } },
      isTraitActive: (id: string) => id === 'offhand' && trait,
    },
    system: {
      id: 'strike-knife',
      activation: { consumption },
      schema: {
        getField: () => ({ element: { constructor: { getModelForType: () => Model } } }),
      },
    },
  };
}

type Strike = ReturnType<typeof strike>;

const use = (item: object) => on.get('cosmere-rpg.preUseItem')!(item, {});

/** La fenêtre du système : coûts copiés à l'ouverture, montant au minimum (`item-consume.ts`). */
function open(item: Strike) {
  use(item);
  const consumeData = item.system.activation.consumption.map((entry) => {
    const clone = entry.clone();
    clone.value.actual = clone.value.min;
    return clone;
  });
  const element = document.createElement('dialog');
  element.innerHTML = `<form>${consumeData
    .map((_, index) => `<input name="[${index}].value" value="0">`)
    .join('')}</form>`;
  const dialog = { item, consumeData };
  const render = () => on.get('renderItemConsumeDialog')!(dialog, element);
  render();
  return { consumeData, element, render };
}

const notes = (element: HTMLElement) =>
  [...element.querySelectorAll('.cac-cost-note')].map((note) => note.textContent);

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('Strike en main secondaire', () => {
  it('propose 2 focus de l’acteur, modifiables, avec la raison ; l’objet reste tel quel', async () => {
    const item = strike();
    const original = item.system.activation.consumption;
    const { consumeData, element } = open(item);
    expect(consumeData).toEqual([
      expect.objectContaining({
        type: 'resource',
        resource: 'foc',
        value: { min: 0, max: 2, actual: 2 },
        matchDocument: { steps: [{ target: 'parent' }, { target: 'parent' }] },
      }),
    ]);
    expect(element.querySelector('input')!.value).toBe('2');
    expect(notes(element)).toEqual(['cosmere-advanced-cards.offhandStrike.reason Kal 2']);
    await settle();
    expect(item.system.activation.consumption).toBe(original);
  });

  it('1 focus avec le trait Offhand actif, qui est dit', () => {
    const { consumeData, element } = open(strike({ trait: true }));
    expect(consumeData[0]!.value.actual).toBe(1);
    expect(notes(element)).toEqual(['cosmere-advanced-cards.offhandStrike.reasonTrait Kal 1']);
  });

  it('garde le montant du joueur quand la fenêtre se redessine', () => {
    const { consumeData, element, render } = open(strike());
    consumeData[0]!.value.actual = 0;
    render();
    expect(consumeData[0]!.value.actual).toBe(0);
    expect(notes(element)).toHaveLength(1);
  });

  it('s’ajoute après les coûts de l’action (munitions)', () => {
    const ammo = new Model({ type: 'itemResource', resource: 'ammo', value: { min: 1, max: 1 } });
    const { consumeData, element } = open(strike({ consumption: [ammo] }));
    expect(consumeData.map(({ resource, value }) => [resource, value.actual])).toEqual([
      ['ammo', 1],
      ['foc', 2],
    ]);
    expect(element.querySelectorAll('input')[1]!.value).toBe('2');
  });

  it.each([
    ['main principale', { hand: 'main_hand' }],
    ['arme à deux mains', { hold: 'two_handed' }],
    ['arme rangée', { equipped: false }],
    ['autre action que Strike', { isStrike: false }],
    ['arme sans porteur', { owned: false }],
  ])('rien : %s', (_, options) => {
    const { consumeData, element } = open(strike(options));
    expect(consumeData).toEqual([]);
    expect(notes(element)).toEqual([]);
  });

  it('rien pour une action sans arme (Unarmed Attack)', () => {
    const item = { ...strike({ isStrike: false }), parent: null };
    use(item);
    expect(item.system.activation.consumption).toEqual([]);
  });

  it('réglage coupé : rien', () => {
    values.set('offhandStrike', false);
    expect(open(strike()).consumeData).toEqual([]);
  });

  it('textes présents dans les deux langues', () => {
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of ['reason', 'reasonTrait']) {
        const value = lang[`cosmere-advanced-cards.offhandStrike.${key}`];
        expect(value).toContain('{name}');
        expect(value).toContain('{amount}');
      }
    }
  });
});

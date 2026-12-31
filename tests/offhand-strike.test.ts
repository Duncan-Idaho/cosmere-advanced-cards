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

  it('rien pour une autre action sans arme (Cheap Shot, Reactive Strike)', () => {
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
      for (const key of ['reason', 'reasonTrait', 'unarmedReason', 'unarmedReasonExpertise']) {
        const value = lang[`cosmere-advanced-cards.offhandStrike.${key}`];
        expect(value).toContain('{name}');
        expect(value).toContain('{amount}');
      }
    }
  });
});

describe('mains nues et mains du tour', () => {
  let combat: { id: string; round: number; started: boolean; combatants: object[] };
  let warnings: string[];
  let expertises: { type: string; id: string }[];

  beforeEach(() => {
    combat = {
      id: 'fight',
      round: 1,
      started: true,
      combatants: [{ id: 'c1', actor: { uuid: 'Actor.kal' } }],
    };
    warnings = [];
    expertises = [];
    (game as unknown as { combats: object[] }).combats = [combat];
    vi.stubGlobal('ui', {
      notifications: { warn: (text: string) => warnings.push(text.split(' ')[0]!) },
    });
  });

  const actor = (type = 'character') => ({
    uuid: 'Actor.kal',
    name: 'Kal',
    type,
    system: { expertises },
  });

  const weapon = (options: Options = {}) => ({
    ...strike({ hand: 'main_hand', ...options }),
    actor: actor(),
  });

  const unarmed = (id = 'unarmed-attack', type = 'character') => ({
    ...strike({ isStrike: false }),
    actor: actor(type),
    parent: { documentName: 'Actor' },
    system: { ...strike().system, id },
  });

  /** L'attaque menée à son terme : la fenêtre, puis `useItem`. */
  function attack(item: object) {
    const { consumeData, element } = open(item as Strike);
    on.get('cosmere-rpg.useItem')!(item, {});
    return { cost: consumeData.map(({ value }) => value.actual), notes: notes(element) };
  }

  const settledAttack = async (item: object) => {
    const result = attack(item);
    await settle();
    return result;
  };

  const key = (name: string) => `cosmere-advanced-cards.offhandStrike.${name}`;

  it.each(['unarmed-attack', 'unarmed'])('%s : rien en première Strike', (id) => {
    expect(attack(unarmed(id)).cost).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it.each(['unarmed-attack', 'unarmed'])(
    '%s après l’arme principale : 2 focus, avec la raison, pris une fois sur l’acteur',
    async (id) => {
      await settledAttack(weapon());
      const item = unarmed(id);
      const { consumeData, element } = open(item as unknown as Strike);
      expect(consumeData[0]!.value.actual).toBe(2);
      expect(consumeData[0]!.matchDocument).toEqual({ steps: [{ target: 'parent' }] });
      expect(notes(element)).toEqual([`${key('unarmedReason')} Kal 2`]);
    },
  );

  it.each(['unarmed', 'unarmed-attack'])('1 focus avec l’expertise %s', async (id) => {
    expertises.push({ type: 'weapon', id });
    await settledAttack(weapon());
    expect(attack(unarmed()).notes).toEqual([`${key('unarmedReasonExpertise')} Kal 1`]);
  });

  it('mains nues puis arme principale : rappel, sans coût', async () => {
    await settledAttack(unarmed());
    expect(attack(weapon()).cost).toEqual([]);
    expect(warnings).toEqual([key('handUsed')]);
  });

  it('mains nues puis arme secondaire : coût de la main secondaire, sans rappel', async () => {
    await settledAttack(unarmed());
    expect(attack(weapon({ hand: 'off_hand' })).cost).toEqual([2]);
    expect(warnings).toEqual([]);
  });

  it('arme secondaire puis mains nues : la principale est libre', async () => {
    await settledAttack(weapon({ hand: 'off_hand' }));
    expect(attack(unarmed()).cost).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('arme à deux mains et mains nues : rappel dans les deux ordres', async () => {
    await settledAttack(weapon({ hold: 'two_handed' }));
    expect(attack(unarmed()).cost).toEqual([]);
    expect(warnings).toEqual([key('handsUsed')]);
    combat.round = 2;
    warnings.length = 0;
    await settledAttack(unarmed());
    attack(weapon({ hold: 'two_handed' }));
    expect(warnings).toEqual([key('handUsed')]);
  });

  it('troisième Strike à mains nues : rappel, sans coût', async () => {
    await settledAttack(unarmed());
    expect((await settledAttack(unarmed())).cost).toEqual([2]);
    expect(attack(unarmed()).cost).toEqual([]);
    expect(warnings).toEqual([key('handsUsed')]);
  });

  it('attaque abandonnée à la fenêtre : la main reste libre', () => {
    use(weapon());
    expect(attack(unarmed()).cost).toEqual([]);
  });

  it('tout repart au round suivant, ou quand son tour commence', async () => {
    await settledAttack(weapon());
    combat.round = 2;
    expect((await settledAttack(unarmed())).cost).toEqual([]);
    const change = (previous: string | null, current: string | null) =>
      on.get('combatTurnChange')!(combat, { combatantId: previous }, { combatantId: current });
    change('c1', 'c1');
    expect(attack(unarmed()).cost).toEqual([2]);
    change(null, 'c1');
    expect(attack(unarmed()).cost).toEqual([]);
  });

  it('hors rencontre : ni compte ni coût', async () => {
    combat.started = false;
    await settledAttack(weapon());
    expect(attack(unarmed()).cost).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('adversaire : ses mains ne se comptent pas', async () => {
    await settledAttack({ ...weapon(), actor: actor('adversary') });
    expect(attack(unarmed('unarmed-attack', 'adversary')).cost).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('réglage coupé : ni coût ni rappel', async () => {
    await settledAttack(weapon());
    values.set('offhandStrike', false);
    expect(attack(unarmed()).cost).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

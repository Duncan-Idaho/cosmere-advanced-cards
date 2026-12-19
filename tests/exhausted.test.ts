// @vitest-environment jsdom
// Pénalité d'Exhausted (#66) : les hooks du système joués sur des doublures, et la limite à 0.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as conditions from '../src/features/conditions';
import { registerRollSources } from '../src/roll-sources';
import { installPenaltyFloor } from '../src/roll-sources/penalty';
import { fakeRoll, openDialog, type Roll } from './roll-doubles';

let hooks: Map<string, (...args: unknown[]) => unknown>;
let settings: Map<string, unknown>;
let effects: { statuses: Set<string>; system: { stacks?: number | null } }[];

const actor = {
  getMode: () => null,
  items: [],
  statuses: new Set<string>(),
  get appliedEffects() {
    return effects;
  },
};

const exhausted = (...levels: (number | null)[]) =>
  (effects = levels.map((stacks) => ({ statuses: new Set(['exhausted']), system: { stacks } })));

class OperatorTerm {
  constructor(readonly data: { operator: string }) {}
}
class NumericTerm {
  constructor(readonly data: { number: number; options?: { flavor?: string } }) {}
}

beforeEach(() => {
  exhausted();
  hooks = new Map();
  settings = new Map();
  const localize = (key: string) =>
    key === 'COSMERE.Status.Exhausted' ? 'Exhausted' : ((en as Record<string, string>)[key] ?? key);
  vi.stubGlobal('CONFIG', {
    COSMERE: { statuses: { exhausted: { label: 'COSMERE.Status.Exhausted' } } },
  });
  const format = (key: string, data: Record<string, string> = {}) =>
    localize(key).replace(/\{(\w+)\}/g, (_, name: string) => data[name]!);
  vi.stubGlobal('game', {
    i18n: { format, localize },
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        settings.set(key, data.default),
      get: (_: string, key: string) => settings.get(key),
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
  });
  vi.stubGlobal('ChatMessage', { getSpeakerActor: () => actor });
  vi.stubGlobal('foundry', { dice: { terms: { OperatorTerm, NumericTerm } } });
  conditions.register();
  registerRollSources();
});

afterEach(() => vi.unstubAllGlobals());

/** Les termes ajoutés au jet : `[opérateur, nombre]`. */
const added = (roll: Roll) =>
  (roll.terms as unknown[]).flatMap((term, index, terms) =>
    term instanceof NumericTerm
      ? [[(terms[index - 1] as OperatorTerm).data.operator, term.data.number]]
      : [],
  );

function card(roll: { options: object }) {
  const html = document.createElement('div');
  html.innerHTML = '<div class="chat-card"></div>';
  conditions.onRenderCard({ rolls: [roll] } as never, html);
  return [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);
}

type Kind = 'Skill' | 'Item' | 'Attack';

function preRoll(kind: Kind, extra = {}) {
  const roll = fakeRoll();
  const data = { skill: { id: 'inm' }, context: kind };
  const config = { data, messageData: { speaker: {} }, ...extra };
  hooks.get(`cosmere-rpg.pre${kind}Roll`)!(roll, { actor, system: {} }, config);
  return { roll, data };
}

const LINE = (value: number) => `Exhausted: −${value} to the test result.`;

describe.each<Kind>(['Skill', 'Item', 'Attack'])('jet %s sans fenêtre', (kind) => {
  it.each<[string, (number | null)[], number]>([
    ['un niveau', [1], 1],
    ['un effet sans niveau compte pour 1', [null], 1],
    ['plusieurs niveaux', [3], 3],
    ['plusieurs effets additionnés', [2, 3], 5],
  ])('%s', (_, levels, total) => {
    exhausted(...levels);
    const { roll } = preRoll(kind);
    roll.evaluate();
    expect(added(roll)).toEqual([['-', total]]);
    expect(roll.resetFormula).toHaveBeenCalled();
    expect(card(roll)).toEqual([LINE(total)]);
  });

  it('sans l’état ou réglage coupé : ni terme ni ligne', () => {
    const none = preRoll(kind).roll;
    exhausted(2);
    settings.set('conditions', false);
    const off = preRoll(kind).roll;
    for (const roll of [none, off]) {
      roll.evaluate();
      expect(added(roll)).toEqual([]);
      expect(card(roll)).toEqual([]);
    }
  });
});

describe('fenêtre de jet et d’attaque', () => {
  function open(kind: Kind) {
    if (kind !== 'Attack') {
      const { roll, data } = preRoll(kind);
      const window = openDialog(hooks, data);
      return { window, submit: () => (window.submit(roll), roll) };
    }
    const attack = { skillTest: { skill: 'inm' } as Record<string, unknown> };
    hooks.get('cosmere-rpg.preAttackRollConfiguration')!(attack, { actor, system: {} });
    const window = openDialog(hooks, {}, { test: attack.skillTest });
    const submit = () => {
      const { roll } = preRoll('Attack', { cacSources: attack.skillTest.cacSources });
      roll.evaluate();
      return roll;
    };
    return { window, submit };
  }

  describe.each<Kind>(['Skill', 'Item', 'Attack'])('jet %s', (kind) => {
    it.each([true, false])('case cochée d’avance ; gardée : %s', (kept) => {
      exhausted(2);
      const { window, submit } = open(kind);
      const box = window.element.querySelector<HTMLInputElement>('.cac-penalty')!;
      expect(box.checked).toBe(true);
      expect(window.note()).toContain('Exhausted: −2');
      if (!kept) {
        box.checked = false;
        box.dispatchEvent(new Event('change'));
      }
      const roll = submit();
      expect(added(roll)).toEqual(kept ? [['-', 2]] : []);
      expect(card(roll)).toEqual(kept ? [LINE(2)] : []);
    });
  });
});

describe('le résultat ne descend pas sous 0', () => {
  /** Comme le système : `total` est lu sur `_total`, et `getHTML` additionne le d20 et les bonus. */
  class Roll {
    _total = 0;
    options: object = {};
    entries: number[] = [];
    get total() {
      return this._total;
    }
  }
  class D20Roll extends Roll {
    get hasRolledOpportunity() {
      return false;
    }
    async getHTML() {
      return this.entries
        .map((value) => `<h4 class="dice-total ignored">\n                ${value}\n</h4>`)
        .join('');
    }
  }
  const penalized = { cacSources: { sources: [{ penalty: { value: 4 } }] } };

  installPenaltyFloor([Roll, D20Roll] as never);
  installPenaltyFloor([Roll, D20Roll] as never);

  const make = (options: object, total: number) =>
    Object.assign(new D20Roll(), { options, _total: total });

  it('total d’un jet pénalisé, même recalculé après coup', () => {
    const roll = make(penalized, -3);
    expect(roll.total).toBe(0);
    roll._total = 5;
    expect(roll.total).toBe(5);
  });

  it('sans pénalité, ou case décochée, le total du système reste', () => {
    expect(make({}, -3).total).toBe(-3);
    expect(make({ cacSources: { sources: [{ penalty: undefined }] } }, -3).total).toBe(-3);
  });

  it('les totaux montrés sur la carte aussi', async () => {
    const roll = make(penalized, -3);
    roll.entries = [-3, 7];
    const html = await roll.getHTML();
    expect([...html.matchAll(/>\s*(-?\d+)\s*</g)].map(([, value]) => value)).toEqual(['0', '7']);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as raiseStakes from '../src/features/raise-stakes';
import { registerRollSources } from '../src/roll-sources';

type Callback = (...args: unknown[]) => unknown;

let enabled: boolean | undefined;
let on: Map<string, Callback>;

beforeEach(() => {
  enabled = undefined;
  on = new Map();
  let initial: unknown;
  vi.stubGlobal('game', {
    settings: {
      register: (_: string, _key: string, data: { default: unknown }) => (initial = data.default),
      get: () => enabled ?? initial,
    },
  });
  vi.stubGlobal('Hooks', { on: (name: string, callback: Callback) => on.set(name, callback) });
  raiseStakes.register();
  registerRollSources();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const action = (id: string, type = 'action') => ({ type, system: { id } });

/** La fenêtre d'attaque, ouverte par l'objet (`item.ts:1095` du système 3.1.2). */
function attack(item: object) {
  const options = { skillTest: { plotDie: false } };
  on.get('cosmere-rpg.preAttackRollConfiguration')!(options, item);
  return options.skillTest.plotDie;
}

/** La fenêtre d'un test sans dégâts (`dice/index.ts:117`). */
function test(item: object | undefined) {
  const config = { plotDie: false };
  on.get('cosmere-rpg.preItemRollConfiguration')!(config, item);
  return config.plotDie;
}

describe('Cheap Shot et Subtle Takedown : « Raise the Stakes » coché d’office', () => {
  it.each(['cheap-shot', 'subtle-takedown'])('coche la case des deux fenêtres : %s', (id) => {
    expect(attack(action(id))).toBe(true);
    expect(test(action(id))).toBe(true);
  });

  it.each([action('unarmed-attack'), action('cheap-shot', 'talent')])(
    'laisse la fenêtre de $system.id ($type) telle quelle',
    (item) => {
      expect(attack(item)).toBe(false);
      expect(test(item)).toBe(false);
    },
  );

  it('ne fait rien sans objet', () => {
    expect(test(undefined)).toBe(false);
  });

  it('ne fait rien, réglage désactivé', () => {
    enabled = false;
    expect(attack(action('cheap-shot'))).toBe(false);
    expect(test(action('cheap-shot'))).toBe(false);
  });
});

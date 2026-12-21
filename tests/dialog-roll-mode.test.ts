// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import * as feature from '../src/features/dialog-roll-mode';

type Callback = (...args: unknown[]) => unknown;

let values: Map<string, unknown>;
let on: Map<string, Callback>;

beforeEach(() => {
  values = new Map([['core.rollMode', 'gmroll']]);
  on = new Map();
  const defaults = new Map<string, unknown>();
  vi.stubGlobal('game', {
    settings: {
      register: (module: string, key: string, data: { default: unknown }) =>
        defaults.set(`${module}.${key}`, data.default),
      get: (module: string, key: string) =>
        values.get(`${module}.${key}`) ?? defaults.get(`${module}.${key}`),
    },
  });
  vi.stubGlobal('Hooks', { on: (name: string, callback: Callback) => on.set(name, callback) });
  feature.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('modeToKeep', () => {
  it('remplace le repli de la fenêtre par le mode demandé', () => {
    expect(feature.modeToKeep('publicroll', 'gmroll')).toBe('gmroll');
    expect(feature.modeToKeep('publicroll', 'selfroll')).toBe('selfroll');
  });
  it('laisse un autre mode rendu par la fenêtre, et le mode public demandé', () => {
    expect(feature.modeToKeep('blindroll', 'gmroll')).toBe('blindroll');
    expect(feature.modeToKeep('publicroll', 'publicroll')).toBe('publicroll');
    expect(feature.modeToKeep('publicroll', undefined)).toBe('publicroll');
  });
});

describe('attaque', () => {
  const pre = () => on.get('cosmere-rpg.preAttackRollConfiguration')!;
  const post = () => on.get('cosmere-rpg.attackRollConfiguration')!;

  it('rend le mode du chat à une attaque que la fenêtre a rendue publique', () => {
    const options = { rollMode: 'gmroll' };
    pre()(options);
    options.rollMode = 'publicroll';
    post()(options);
    expect(options.rollMode).toBe('gmroll');
  });
  it('prend le mode du chat quand aucun mode n’était donné', () => {
    const options: { rollMode?: string } = {};
    pre()(options);
    options.rollMode = 'publicroll';
    post()(options);
    expect(options.rollMode).toBe('gmroll');
  });
  it('ne touche à rien sans le réglage', () => {
    values.set('cosmere-advanced-cards.dialogRollMode', false);
    const options = { rollMode: 'gmroll' };
    pre()(options);
    options.rollMode = 'publicroll';
    post()(options);
    expect(options.rollMode).toBe('publicroll');
  });
});

describe('test de compétence', () => {
  class D20 {
    options: { rollMode?: string } = {};
    get hasRolledOpportunity() {
      return false;
    }
    configureDialog(...args: unknown[]): Promise<D20 | null> {
      void args;
      this.options.rollMode = 'publicroll';
      return Promise.resolve(this);
    }
  }

  it('rend le mode par défaut de la fenêtre au jet', async () => {
    feature.wrapConfigureDialog([D20]);
    const roll = (await new D20().configureDialog({ defaultRollMode: 'blindroll' }))!;
    expect(roll.options.rollMode).toBe('blindroll');
  });
});

it('a ses textes dans les deux langues', () => {
  for (const lang of [en, fr] as Record<string, string>[]) {
    expect(lang['cosmere-advanced-cards.settings.dialogRollMode.name']).toBeTruthy();
    expect(lang['cosmere-advanced-cards.settings.dialogRollMode.hint']).toBeTruthy();
  }
});

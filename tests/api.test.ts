// @vitest-environment jsdom
// L'API publique et le hook des sources (#89), par les hooks du système joués sur des doublures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import { api, registerApi } from '../src/api';
import * as externalSources from '../src/features/external-sources';
import { registerFocusCost } from '../src/focus-cost';
import { COLLECT_HOOK, registerRollSources, type CollectedSource } from '../src/roll-sources';
import { fakeRoll } from './roll-doubles';

type Callback = (...args: unknown[]) => unknown;

let hooks: Map<string, Callback>;
let listeners: Callback[];
const module: { api?: typeof api } = {};
const actor = { name: 'Kal', getMode: () => 'flamestance' };

beforeEach(() => {
  hooks = new Map();
  listeners = [];
  const format = (key: string, data: Record<string, string> = {}) =>
    ((en as Record<string, string>)[key] ?? key).replace(
      /\{(\w+)\}/g,
      (_, name: string) => data[name]!,
    );
  vi.stubGlobal('game', { i18n: { format }, modules: { get: () => module } });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: Callback) => hooks.set(name, callback),
    callAll: (name: string, ...args: unknown[]) => {
      if (name === COLLECT_HOOK) for (const listener of listeners) listener(...args);
    },
  });
  registerRollSources();
  registerFocusCost();
});

afterEach(() => {
  // Les inscriptions durent d'un essai à l'autre : on les vide par leur identifiant.
  api.addRollSource('other', () => []);
  api.addCostRule('other', () => null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function roll() {
  const die = fakeRoll();
  const data = { skill: { id: 'inm' }, context: 'Item' };
  hooks.get('cosmere-rpg.preItemRoll')!(die, { actor }, { data });
  die.evaluate();
  return die;
}

function card(rolled: { options: object }) {
  const html = document.createElement('div');
  html.innerHTML = '<div class="chat-card"></div>';
  externalSources.onRenderCard({ rolls: [rolled] }, html);
  return [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);
}

it('posée sur le module, avec la posture courante', () => {
  registerApi();
  expect(module.api).toBe(api);
  expect(api.currentStance(actor)).toBe('flamestance');
  expect(api.currentStance({ getMode: () => 'end-stance' })).toBeNull();
});

it('refuse une inscription sans identifiant ou sans fonction', () => {
  expect(() => api.addRollSource('', () => [])).toThrow(TypeError);
  expect(() => api.addCostRule('x', null as never)).toThrow(TypeError);
});

describe('sources de jet', () => {
  it('une source ajoutée change le jet et la carte dit laquelle', () => {
    api.addRollSource('other', ({ skill }) =>
      skill === 'inm' ? [{ name: 'Autre', mode: 'advantage', opportunity: 18 }] : [],
    );
    const rolled = roll();
    expect(rolled.options.advantageMode).toBe('advantage');
    expect(rolled.options.opportunity).toBe(18);
    expect(card(rolled)).toContain('Autre: advantage on the d20.');
  });

  it('une source mal formée est journalisée et écartée, sans les autres', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.addRollSource('other', () => [null as never, { name: 'Sûre', mode: 'disadvantage' }]);
    expect(roll().options.advantageMode).toBe('disadvantage');
    expect(error).toHaveBeenCalledOnce();
  });

  it('le hook voit les sources rassemblées, et peut en ajouter ou en retirer', () => {
    api.addRollSource('other', () => [{ name: 'Retirée', mode: 'disadvantage' }]);
    const seen: CollectedSource[] = [];
    listeners.push((context, sources) => {
      const list = sources as CollectedSource[];
      expect(context).toMatchObject({ actor, skill: 'inm', isAttack: false });
      seen.push(...list);
      list.splice(0, list.length, { name: 'Crochet', mode: 'advantage' } as CollectedSource);
    });

    const rolled = roll();

    expect(seen).toEqual([{ from: 'api:other', name: 'Retirée', mode: 'disadvantage' }]);
    expect(rolled.options.advantageMode).toBe('advantage');
    expect(rolled.options.cacSources!.sources.map(({ from, name }) => [from, name])).toEqual([
      ['hook', 'Crochet'],
    ]);
    expect(card(rolled)).toEqual(['Crochet: advantage on the d20.']);
  });

  it('un écouteur en échec ne perd pas les sources', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.addRollSource('other', () => [{ name: 'Autre', mode: 'advantage' }]);
    listeners.push(() => {
      throw new Error('boum');
    });
    expect(roll().options.advantageMode).toBe('advantage');
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('règles de coût', () => {
  function use(consumption: object[] = []) {
    const item = { actor, system: { activation: { consumption } } };
    hooks.get('cosmere-rpg.preUseItem')!(item, {});
    return item.system.activation.consumption;
  }

  it('change le coût avant la fenêtre, sans toucher la liste de l’objet', () => {
    const original = [{ type: 'resource' }];
    api.addCostRule('other', (_item, _actor, consumption) => {
      consumption.push({ type: 'resource' } as never);
      return { consumption, reason: 'raison' };
    });
    expect(use(original)).toHaveLength(2);
    expect(original).toHaveLength(1);
  });

  it('un changement mal formé est journalisé et ignoré', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.addCostRule('other', () => ({ reason: 'sans coût' }) as never);
    expect(use()).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
  });
});

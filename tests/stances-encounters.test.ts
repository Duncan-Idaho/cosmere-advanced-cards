// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addFlurryButton,
  filterId,
  fitsFlurry,
  freeChange,
  stoneCost,
  registerEncounters,
  REGISTER_HOOK,
} from '../src/features/stances/encounters';
import { cesDouble, type CesDouble } from './ces-double';

const CARDS = 'cosmere-advanced-cards';
const ENCOUNTERS = 'cosmere-advanced-encounters';

let targets: { id: string }[];
let api: { addActionGroup: ReturnType<typeof vi.fn> } | undefined;
let flags: Record<string, unknown>;
let combat: { started: boolean; round: number; combatants: unknown[] };
let owner: boolean;
let ces: CesDouble;
let mode: string;
let once: Map<string, (api: unknown) => void>;

const combatant = {
  tokenId: 'hero',
  get actor() {
    return { uuid: 'Actor.hero', isOwner: owner, stance: mode };
  },
  getFlag: (scope: string, key: string) => flags[`${scope}.${key}`],
  setFlag: vi.fn(async (scope: string, key: string, value: unknown) => {
    flags[`${scope}.${key}`] = value;
  }),
};

beforeEach(() => {
  targets = [];
  api = { addActionGroup: vi.fn(async () => {}) };
  flags = { [`${CARDS}.flurry`]: { enemies: [{ id: 'foe', name: 'Foe' }] } };
  combat = { started: true, round: 2, combatants: [combatant] };
  owner = true;
  ces = cesDouble();
  mode = 'flamestance';
  once = new Map();
  vi.stubGlobal('game', {
    user: {
      get targets() {
        return new Set(targets);
      },
    },
    modules: {
      get: (id: string) => ces.modules.get(id) ?? { active: true, api },
    },
    combats: { get: () => combat },
    i18n: {
      localize: (key: string) => key,
      format: (key: string, d: object) => key + JSON.stringify(d),
    },
  });
  vi.stubGlobal('Hooks', {
    once: (name: string, callback: (api: unknown) => void) => once.set(name, callback),
    on: () => {},
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const attack = {
  type: 'action',
  system: {
    id: 'strike',
    activation: { type: 'skill_test' },
    damage: { formula: '1d6', type: 'keen' },
  },
};
const action = (id: string) => ({ type: 'action', system: { id } });
const context = (item: object, stance = mode) =>
  ({ item, actor: { uuid: 'Actor.hero', stance }, combatant }) as never;

describe('filtre de l’action réservée', () => {
  it('accepte Gain Advantage pour Flame, Disengage pour Wind, et pas l’inverse', () => {
    expect(fitsFlurry('flamestance', context(action('gain_advantage')))).toBe(true);
    expect(fitsFlurry('flamestance', context(action('disengage')))).toBe(false);
    expect(fitsFlurry('windstance', context(action('disengage'), 'windstance'))).toBe(true);
  });

  it('une attaque : contre un ennemi du rappel, ou sans cible connue', () => {
    expect(fitsFlurry('flamestance', context(attack))).toBe(true);
    targets = [{ id: 'other' }];
    expect(fitsFlurry('flamestance', context(attack))).toBe(false);
    targets = [{ id: 'other' }, { id: 'foe' }];
    expect(fitsFlurry('flamestance', context(attack))).toBe(true);
  });

  it('refuse un soin, une action sans dégâts, et tout une fois la posture quittée', () => {
    const heal = {
      ...attack,
      system: { ...attack.system, damage: { formula: '1d6', type: 'heal' } },
    };
    expect(fitsFlurry('flamestance', context(heal))).toBe(false);
    expect(fitsFlurry('flamestance', context(action('recover')))).toBe(false);
    expect(fitsFlurry('flamestance', context(attack, 'ironstance'))).toBe(false);
  });
});

describe('passage gratuit de Vigilant', () => {
  const system = (id: string) => ({ type: 'action', system: { id, modality: 'stance' } });
  const handbook = {
    type: 'action',
    system: { id: 'flame-stance', modality: '' },
    parent: { type: 'talent', system: { id: 'flamestance', modality: 'stance' } },
  };

  it('une autre posture coûte 0, sous les deux formes de données', () => {
    expect(freeChange(context(system('flamestance'), 'vigilant-stance'))).toEqual({ value: 0 });
    expect(freeChange(context(handbook, 'vigilant-stance'))).toEqual({ value: 0 });
  });

  it('rien hors de Vigilant, pour Vigilant elle-même, End Stance ou une autre action', () => {
    expect(freeChange(context(system('flamestance'), 'ironstance'))).toBeUndefined();
    expect(freeChange(context(system('vigilant-stance'), 'vigilant-stance'))).toBeUndefined();
    expect(freeChange(context(system('end-stance'), 'vigilant-stance'))).toBeUndefined();
    expect(freeChange(context(attack, 'vigilant-stance'))).toBeUndefined();
  });
});

it('enregistre les deux filtres et les coûts quand le fork le demande', () => {
  let enabled = true;
  registerEncounters({
    stances: () => enabled,
    positions: () => true,
    vigilant: () => enabled,
    stone: () => enabled,
  });
  const filters = new Map<string, (c: unknown) => boolean>();
  const costs: ((c: unknown) => unknown)[] = [];
  once.get(REGISTER_HOOK)!({
    registerActionFilter: (id: string, filter: (c: unknown) => boolean) => filters.set(id, filter),
    registerActionCost: (_: string, cost: (c: unknown) => unknown) => costs.push(cost),
  });
  expect([...filters.keys()]).toEqual([filterId('flamestance'), filterId('windstance')]);
  const use = context(action('gain_advantage'));
  expect(filters.get(filterId('flamestance'))!(use)).toBe(true);
  enabled = false;
  expect(filters.get(filterId('flamestance'))!(use)).toBe(false);
  expect(costs[0]!(use)).toBeUndefined();
});

describe('bouton du rappel', () => {
  const message = {
    flags: {
      [CARDS]: {
        flurry: {
          stance: 'flamestance' as const,
          combat: 'c',
          round: 2,
          token: 'hero',
          enemies: [{ id: 'foe', name: 'Foe' }],
        },
      },
    },
  };
  const render = () => {
    const html = document.createElement('li');
    html.innerHTML = '<div class="message-content"><p>rappel</p></div>';
    addFlurryButton(message, html);
    return html;
  };
  const button = () => render().querySelector('button');

  it('réserve une action filtrée et dit la restriction', async () => {
    const html = render();
    expect(html.textContent).toContain('flamestance.restriction{"enemies":"Foe"}');
    html.querySelector('button')!.click();
    await vi.waitFor(() => expect(api!.addActionGroup).toHaveBeenCalled());
    expect(api!.addActionGroup.mock.calls[0]![1]).toMatchObject({
      count: 1,
      filter: filterId('flamestance'),
    });
    expect(flags[`${CARDS}.flurry`]).toEqual({ enemies: [{ id: 'foe', name: 'Foe' }] });
  });

  it('grisé tant que le combattant a le groupe', () => {
    flags[`${ENCOUNTERS}.actionsAvailableGroups`] = [{ filter: filterId('flamestance') }];
    expect(button()!.disabled).toBe(true);
  });

  it('absent sans l’API, au round suivant, hors posture ou pour un autre joueur', () => {
    combat.round = 3;
    expect(button()).toBeNull();
    combat.round = 2;
    mode = 'ironstance';
    expect(button()).toBeNull();
    mode = 'flamestance';
    owner = false;
    expect(button()).toBeNull();
    owner = true;
    api = undefined;
    expect(button()).toBeNull();
  });
});

describe('surcoût de Stonestance', () => {
  const token = (id: string, x: number, disposition: number, stance?: string) => ({
    id,
    uuid: `Token.${id}`,
    x,
    y: 5,
    disposition,
    hidden: false,
    actor: { uuid: `Actor.${id}`, statuses: new Set<string>(), stance },
  });
  const scene = {
    tokens: [
      token('guard', 5, 1, 'stonestance'),
      token('brute', 6, -1),
      token('ally', 7, 1),
      token('far', 12, -1),
    ],
  };
  beforeEach(() => {
    for (const one of scene.tokens) ces.tokens.set(one.uuid, one);
  });
  const cost = (item: object, from = 'brute', value = 1, type = 'act') =>
    stoneCost({
      item,
      actor: { uuid: 'Actor.brute' },
      cost: { type, value },
      combatant: { getFlag: () => undefined, token: { id: from, parent: scene } },
    } as never);

  it('une attaque contre un allié du gardien, à sa portée : une action de plus', () => {
    targets = [{ id: 'ally' }];
    expect(cost(attack)).toEqual({ value: 2 });
    expect(cost(attack, 'brute', 2)).toEqual({ value: 3 });
  });

  it('rien sans cible, contre le gardien seul, hors de portée ou sans attaque', () => {
    expect(cost(attack)).toBeUndefined();
    targets = [{ id: 'guard' }];
    expect(cost(attack)).toBeUndefined();
    targets = [{ id: 'ally' }];
    expect(cost(attack, 'far')).toBeUndefined();
    expect(cost(action('disengage'))).toBeUndefined();
    expect(cost(attack, 'brute', 1, 'rea')).toBeUndefined();
    expect(cost(attack, 'brute', 0)).toBeUndefined();
  });
});

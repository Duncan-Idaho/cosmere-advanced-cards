import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  flurry,
  inReach,
  placeOf,
  stoneGuards,
  type Piece,
} from '../src/features/stances/position-rules';
import { registerPositions, remind, warnStone } from '../src/features/stances/positions';

let next = 0;
const piece = (x: number, y: number, extra: Partial<Piece> = {}): Piece => ({
  id: `p${next++}`,
  disposition: -1,
  x,
  y,
  z: 0,
  width: 1,
  height: 1,
  reach: 1,
  stance: null,
  ...extra,
});
const friend = (x: number, y: number, extra: Partial<Piece> = {}) =>
  piece(x, y, { disposition: 1, ...extra });

describe('portée', () => {
  const self = friend(5, 5);

  it.each([
    ['voisin', piece(6, 5), true],
    ['en diagonale', piece(6, 6), true],
    ['à une case vide', piece(7, 5), false],
    ['au-dessus d’une case', piece(6, 5, { z: 1 }), true],
    ['au-dessus de deux cases', piece(6, 5, { z: 2 }), false],
    ['grand jeton touchant', piece(3, 4, { width: 2, height: 2 }), true],
  ])('%s', (_, other, expected) => {
    expect(inReach(self, other)).toBe(expected);
  });

  it('une arme à allonge porte une case de plus', () => {
    expect(inReach(friend(5, 5, { reach: 2 }), piece(7, 5))).toBe(true);
    expect(inReach(friend(5, 5, { reach: 2 }), piece(8, 5))).toBe(false);
  });
});

describe('mesure', () => {
  const grid = { size: 100, distance: 5 };
  const at = { x: 600, y: 600, elevation: 0, width: 1, height: 1 };

  it('lit la position d’arrivée d’un jeton en cours d’animation (#114)', () => {
    const moving = { ...at, x: 1130.5, y: 870.2, _source: at };
    expect(placeOf(moving, grid)).toEqual({ x: 6, y: 6, z: 0, width: 1, height: 1 });
  });
});

describe('diagonale', () => {
  const self = (stance: string) => friend(5, 5, { stance });

  it('Flame : un ennemi en diagonale compte, pas à deux cases ; un allié en diagonale l’empêche', () => {
    const enemy = piece(6, 6);
    expect(flurry(self('flamestance'), [enemy])).toBe('flamestance');
    expect(flurry(self('flamestance'), [piece(7, 7)])).toBeNull();
    expect(flurry(self('flamestance'), [enemy, friend(4, 4)])).toBeNull();
    expect(flurry(self('flamestance'), [enemy, friend(7, 7)])).toBeNull();
  });

  it('Wind et Stone comptent la diagonale comme la face', () => {
    expect(flurry(self('windstance'), [piece(6, 6), piece(4, 4)])).toBe('windstance');
    const guard = self('stonestance');
    const attacker = piece(6, 6);
    expect(stoneGuards(attacker, [friend(7, 7)], [guard])).toHaveLength(1);
  });
});

describe('Flame', () => {
  const self = friend(5, 5, { stance: 'flamestance' });
  const enemy = piece(6, 5);

  it('un seul ennemi, aucun allié autour : rappel', () => {
    expect(flurry(self, [enemy, friend(9, 9), piece(12, 5)])).toBe('flamestance');
  });

  it('aucun ou deux ennemis : rien', () => {
    expect(flurry(self, [])).toBeNull();
    expect(flurry(self, [enemy, piece(4, 5)])).toBeNull();
  });

  it('un allié à portée du personnage ou de l’ennemi : rien', () => {
    expect(flurry(self, [enemy, friend(4, 5)])).toBeNull();
    expect(flurry(self, [enemy, friend(7, 5)])).toBeNull();
  });

  it('les neutres ne sont ni ennemis ni alliés', () => {
    expect(flurry(self, [enemy, piece(4, 5, { disposition: 0 })])).toBe('flamestance');
  });
});

describe('Wind', () => {
  const self = friend(5, 5, { stance: 'windstance' });

  it('au moins deux ennemis à portée', () => {
    expect(flurry(self, [piece(6, 5)])).toBeNull();
    expect(flurry(self, [piece(6, 5), piece(4, 5), friend(5, 6)])).toBe('windstance');
  });

  it('les autres postures ne rappellent rien', () => {
    const enemies = [piece(6, 5), piece(4, 5)];
    expect(flurry(friend(5, 5, { stance: 'ironstance' }), enemies)).toBeNull();
    expect(flurry(friend(5, 5), enemies)).toBeNull();
  });
});

describe('Stone', () => {
  const guard = friend(5, 5, { stance: 'stonestance' });
  const attacker = piece(6, 5);
  const ally = friend(7, 5);

  it('un ennemi à portée attaque un allié', () => {
    expect(stoneGuards(attacker, [ally], [guard, attacker, ally])).toEqual([
      { guard, victims: [ally] },
    ]);
  });

  it('rien si le gardien est la seule cible, ou l’allié lui-même en Stonestance', () => {
    const other = friend(7, 6, { stance: 'stonestance' });
    expect(stoneGuards(attacker, [guard], [guard, attacker])).toEqual([]);
    expect(stoneGuards(attacker, [other], [guard, attacker, other])).toEqual([]);
  });

  it('rien si l’attaquant est hors de portée ou du même camp', () => {
    expect(stoneGuards(piece(8, 5), [ally], [guard])).toEqual([]);
    expect(stoneGuards(friend(6, 5), [ally], [guard])).toEqual([]);
  });
});

describe('messages', () => {
  let values: Map<string, unknown>;
  let hooks: Map<string, (...args: unknown[]) => void>;
  let created: { content: string; whisper: string[]; flags: object }[];
  let tokens: ReturnType<typeof token>[];
  let combat: { id: string; active: boolean; started: boolean; round: number };
  let damage: { formula: string; type: string } | undefined;
  let activeGM: boolean;

  const token = (
    id: string,
    column: number,
    disposition: number,
    stance?: string,
    { hidden = false, statuses = [] as string[] } = {},
  ) => ({
    id,
    name: id,
    actorId: `actor-${id}`,
    x: column * 100,
    y: 500,
    width: 1,
    height: 1,
    elevation: 0,
    disposition,
    hidden,
    actor: {
      uuid: `Actor.${id}`,
      name: id,
      statuses: new Set(statuses),
      items: [],
      getMode: () => stance,
      setMode: async () => {},
      allApplicableEffects: () => [],
      testUserPermission: (user: { id: string }) => user.id === 'owner',
    },
  });

  const scene = {
    id: 'scene',
    grid: { size: 100, distance: 5 },
    get tokens() {
      return tokens;
    },
  };

  beforeEach(() => {
    values = new Map();
    hooks = new Map();
    created = [];
    combat = { id: `combat${next++}`, active: true, started: true, round: 1 };
    damage = { formula: '1d6', type: 'keen' };
    activeGM = true;
    vi.stubGlobal('game', {
      settings: {
        register: () => {},
        get: (_: string, key: string) => values.get(key) ?? true,
      },
      i18n: { format: (key: string, data: object) => `${key} ${JSON.stringify(data)}` },
      users: Object.defineProperty(
        [
          { id: 'gm', isGM: true },
          { id: 'owner', isGM: false },
          { id: 'other', isGM: false },
        ],
        'activeGM',
        { get: () => ({ isSelf: activeGM }) },
      ),
      messages: [],
      scenes: { get: () => scene },
      combats: [
        Object.defineProperty(combat, 'combatants', {
          configurable: true,
          get: () => [{ token: Object.assign(tokens[0]!, { parent: scene }) }],
        }),
      ],
    });
    vi.stubGlobal('Hooks', {
      on: (name: string, callback: (...args: unknown[]) => void) => hooks.set(name, callback),
    });
    vi.stubGlobal('ChatMessage', {
      create: async (data: (typeof created)[number]) => created.push(data),
    });
    vi.stubGlobal('fromUuidSync', () => ({ system: { damage } }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rappelle une fois par round, au MJ et au propriétaire', async () => {
    tokens = [token('hero', 5, 1, 'flamestance'), token('foe', 6, -1)];
    await remind();
    await remind();
    expect(created).toHaveLength(1);
    expect(created[0]!.content).toContain('stances.positions.flamestance');
    expect(created[0]!.whisper).toEqual(['gm', 'owner']);
    combat.round = 2;
    await remind();
    expect(created).toHaveLength(2);
  });

  it('ignore les ennemis cachés ou morts', async () => {
    tokens = [
      token('hero', 5, 1, 'windstance'),
      token('foe', 6, -1),
      token('hidden', 4, -1, undefined, { hidden: true }),
      token('dead', 4, -1, undefined, { statuses: ['dead'] }),
    ];
    await remind();
    expect(created).toEqual([]);
  });

  it('les écoutes groupent les mouvements ; rien hors du MJ actif ou réglage coupé', async () => {
    vi.useFakeTimers();
    tokens = [token('hero', 5, 1, 'flamestance'), token('foe', 6, -1)];
    registerPositions(() => true);
    activeGM = false;
    hooks.get('updateToken')!();
    await vi.advanceTimersByTimeAsync(500);
    activeGM = true;
    values.set('stancesPositions', false);
    hooks.get('updateToken')!();
    await vi.advanceTimersByTimeAsync(500);
    expect(created).toEqual([]);
    values.set('stancesPositions', true);
    hooks.get('updateToken')!();
    hooks.get('updateActor')!();
    await vi.advanceTimersByTimeAsync(500);
    expect(created).toHaveLength(1);
  });

  const card = (targets: string[], rolls: unknown[] = [{}]) => ({
    author: { id: 'other' },
    speaker: { scene: 'scene', token: 'foe' },
    rolls,
    flags: {
      'cosmere-rpg': {
        message: { type: 'action', item: 'Item.x', targets: targets.map((uuid) => ({ uuid })) },
      },
    },
  });

  it('Stone : message au MJ et à l’attaquant', async () => {
    tokens = [token('guard', 5, 1, 'stonestance'), token('foe', 6, -1), token('ally', 7, 1)];
    await warnStone(card(['Actor.ally']));
    expect(created).toHaveLength(1);
    expect(created[0]!.whisper).toEqual(['gm', 'other']);
    expect(created[0]!.content).toContain('"allies":"ally"');
  });

  it('Stone : ni pour un soin, ni sans jet, ni sans dégâts', async () => {
    tokens = [token('guard', 5, 1, 'stonestance'), token('foe', 6, -1), token('ally', 7, 1)];
    await warnStone(card(['Actor.ally'], []));
    damage = { formula: '1d6', type: 'heal' };
    await warnStone(card(['Actor.ally']));
    damage = undefined;
    await warnStone(card(['Actor.ally']));
    expect(created).toEqual([]);
  });
});

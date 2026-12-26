import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPositions, remind, warnStone } from '../src/features/stances/positions';
import { cesDouble, type CesDouble } from './ces-double';

let next = 0;

describe('messages', () => {
  let values: Map<string, unknown>;
  let hooks: Map<string, (...args: unknown[]) => void>;
  let created: { content: string; whisper: string[]; flags: object }[];
  let tokens: ReturnType<typeof token>[];
  let combat: { id: string; active: boolean; started: boolean; round: number };
  let damage: { formula: string; type: string } | undefined;
  let activeGM: boolean;
  let ces: CesDouble;

  const token = (
    id: string,
    column: number,
    disposition: number,
    stance?: string,
    { hidden = false, statuses = [] as string[], row = 5, reach = 5 } = {},
  ) => ({
    id,
    uuid: `Token.${id}`,
    name: id,
    actorId: `actor-${id}`,
    x: column,
    y: row,
    disposition,
    hidden,
    actor: {
      uuid: `Actor.${id}`,
      name: id,
      statuses: new Set(statuses),
      stance,
      reach,
      allApplicableEffects: () => [],
      testUserPermission: (user: { id: string }) => user.id === 'owner',
    },
  });

  const scene = {
    id: 'scene',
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
    ces = cesDouble();
    vi.stubGlobal('game', {
      user: { id: 'other' },
      modules: ces.modules,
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
    vi.stubGlobal('fromUuid', async () => ({ system: { damage } }));
  });

  function place(placed: typeof tokens) {
    tokens = placed;
    for (const one of placed) ces.tokens.set(one.uuid, one);
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rappelle une fois par round, au MJ et au propriétaire', async () => {
    place([token('hero', 5, 1, 'flamestance'), token('foe', 6, -1)]);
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
    place([
      token('hero', 5, 1, 'windstance'),
      token('foe', 6, -1),
      token('hidden', 4, -1, undefined, { hidden: true }),
      token('dead', 4, -1, undefined, { statuses: ['dead'] }),
    ]);
    await remind();
    expect(created).toEqual([]);
  });

  const enemies = () =>
    (
      created[0]!.flags as {
        'cosmere-advanced-cards': { flurry: { enemies: { id: string }[] } };
      }
    )['cosmere-advanced-cards'].flurry.enemies.map(({ id }) => id);

  it('Flame : un allié au contact du personnage ou de l’ennemi l’empêche ; un neutre non', async () => {
    const hero = token('hero', 5, 1, 'flamestance');
    const foe = token('foe', 6, -1);
    for (const ally of [token('ally', 4, 1), token('ally', 7, 1, undefined, { row: 6 })]) {
      place([hero, foe, ally]);
      await remind();
    }
    expect(created).toEqual([]);
    place([hero, foe, token('ally', 9, 1), token('neutral', 4, 0)]);
    await remind();
    expect(created).toHaveLength(1);
    expect(enemies()).toEqual(['foe']);
  });

  it('Wind : deux ennemis à portée, diagonale et allonge comprises', async () => {
    const foes = [token('near', 6, -1, undefined, { row: 6 }), token('far', 3, -1)];
    place([token('hero', 5, 1, 'windstance'), ...foes]);
    await remind();
    expect(created).toEqual([]);
    place([token('hero', 5, 1, 'windstance', { reach: 10 }), ...foes]);
    await remind();
    expect(enemies()).toEqual(['near', 'far']);
  });

  it('les écoutes groupent les mouvements ; rien hors du MJ actif ou réglage coupé', async () => {
    vi.useFakeTimers();
    place([token('hero', 5, 1, 'flamestance'), token('foe', 6, -1)]);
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
    place([token('guard', 5, 1, 'stonestance'), token('foe', 6, -1), token('ally', 7, 1)]);
    await warnStone(card(['Actor.ally']));
    expect(created).toHaveLength(1);
    expect(created[0]!.whisper).toEqual(['gm', 'other']);
    expect(created[0]!.content).toContain('"allies":"ally"');
  });

  it('Stone : écrit par qui attaque, même sans MJ actif, et par lui seul', async () => {
    place([token('guard', 5, 1, 'stonestance'), token('foe', 6, -1), token('ally', 7, 1)]);
    registerPositions(() => true);
    activeGM = false;
    hooks.get('createChatMessage')!(card(['Actor.ally']), {}, 'gm');
    await vi.waitFor(() => expect(created).toEqual([]));
    hooks.get('createChatMessage')!(card(['Actor.ally']), {}, 'other');
    await vi.waitFor(() => expect(created).toHaveLength(1));
  });

  it('Stone : ni pour le gardien visé, ni pour un allié en Stonestance, ni hors de portée', async () => {
    place([
      token('guard', 5, 1, 'stonestance'),
      token('foe', 6, -1),
      token('ally', 7, 1, 'stonestance'),
    ]);
    await warnStone(card(['Actor.guard']));
    await warnStone(card(['Actor.ally']));
    place([token('guard', 3, 1, 'stonestance'), token('foe', 6, -1), token('ally', 7, 1)]);
    await warnStone(card(['Actor.ally']));
    expect(created).toEqual([]);
  });

  it('Stone : ni pour un soin, ni sans jet, ni sans dégâts', async () => {
    place([token('guard', 5, 1, 'stonestance'), token('foe', 6, -1), token('ally', 7, 1)]);
    await warnStone(card(['Actor.ally'], []));
    damage = { formula: '1d6', type: 'heal' };
    await warnStone(card(['Actor.ally']));
    damage = undefined;
    await warnStone(card(['Actor.ally']));
    expect(created).toEqual([]);
  });
});

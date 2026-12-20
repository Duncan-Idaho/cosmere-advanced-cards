import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as injuryEffect from '../src/features/injury-effect';
import {
  EFFECTS_TABLE_ID,
  EFFECTS_TABLE_UUID,
  injuryState,
} from '../src/features/injury-effect/effects';

const ID = 'cosmere-advanced-cards';
const KEY = `${ID}.injuryEffect`;

describe('table des effets', () => {
  it.each([
    [1, { status: 'exhausted', stacks: 1 }],
    [2, { status: 'exhausted', stacks: 1 }],
    [3, { status: 'exhausted', stacks: 2 }],
    [4, { status: 'slowed' }],
    [5, { status: 'slowed' }],
    [6, { status: 'disoriented' }],
    [7, { status: 'surprised' }],
    [8, null],
    [9, null],
    [0, null],
  ])('tirage %i', (total, state) => {
    expect(injuryState(EFFECTS_TABLE_ID, total)).toEqual(state);
  });

  it('ne devine rien d’une autre table', () => {
    expect(injuryState('autre', 1)).toBeNull();
  });
});

type Hook = (...args: unknown[]) => unknown;

let hooks: Map<string, Hook>;
let enabled: boolean;
let mode: 'injury' | 'combat';
let combats: { started: boolean; combatants: { actor: { uuid: string } }[] }[];
let table: { draw: ReturnType<typeof vi.fn> } | null;
let total: number;
let created: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.fn>;
let count = 0;

function message(type: string | null = 'vicious_injury') {
  const flags: Record<string, unknown> = {};
  if (type) {
    flags['cosmere-rpg.injury.details'] = {
      img: `${type}.webp`,
      flags: { 'cosmere-rpg': { 'injury-data': { type } } },
    };
  }
  return {
    id: `injury-${(count += 1)}`,
    speaker: { actor: 'a' },
    whisper: ['gm'],
    blind: true,
    getFlag: (scope: string, key: string) => flags[`${scope}.${key}`],
  };
}

/** La blessure telle que la flèche du système la crée : sans type ni effet. */
function injury(remaining = 12) {
  const self = {
    system: { duration: { remaining } },
    data: {} as Record<string, unknown>,
    effects: [] as Record<string, unknown>[],
    getFlag: (scope: string, key: string) => self.data[`flags.${scope}.${key}`],
    update: vi.fn(async (changes: Record<string, unknown>) => {
      Object.assign(self.data, changes);
    }),
    createEmbeddedDocuments: vi.fn(async (_: string, data: Record<string, unknown>[]) => {
      self.effects.push(...data);
    }),
  };
  return self;
}

const actor = ({ immune = false, items = [] as ReturnType<typeof injury>[] } = {}) => ({
  uuid: 'Actor.a',
  items,
  system: { immunities: { condition: immune ? { exhausted: true } : {} } },
});

/** Laisse finir le travail lancé par un hook. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const admit = (source: ReturnType<typeof message>, who = actor()) =>
  hooks.get('cosmere-rpg.preApplyInjury')!(source, who, {});

/** La flèche : le veto, la blessure, puis son hook. */
async function apply({
  source = message(),
  who = actor(),
  item = injury(),
}: {
  source?: ReturnType<typeof message>;
  who?: ReturnType<typeof actor>;
  item?: ReturnType<typeof injury>;
} = {}) {
  hooks.get('cosmere-rpg.applyInjury')!(source, who, item);
  await settle();
  return item;
}

const card = () => created.mock.calls[0]![0] as { content: string; rolls?: unknown[] };

beforeEach(() => {
  hooks = new Map();
  enabled = true;
  mode = 'injury';
  combats = [];
  total = 3;
  warn = vi.fn();
  created = vi.fn(async () => {});
  table = {
    draw: vi.fn(async () => ({
      roll: { total, render: async () => `<div class="dice-roll">${total}</div>` },
      results: [{ description: 'résultat' }],
    })),
  };
  vi.stubGlobal('game', {
    settings: {
      register: vi.fn(),
      get: (_: string, key: string) => (key === 'injurySurprised' ? mode : enabled),
    },
    users: { activeGM: { isSelf: true } },
    combats,
    i18n: {
      localize: (key: string) => key,
      format: (key: string, data: object) => `${key} ${JSON.stringify(data)}`,
    },
  });
  vi.stubGlobal('CONFIG', {
    statusEffects: ['exhausted', 'slowed', 'disoriented', 'surprised', 'dead'].map((id) => ({
      id,
      _id: `cond${id}`.padEnd(16, '0'),
      name: id,
      img: `${id}.svg`,
    })),
    COSMERE: {
      statuses: Object.fromEntries(
        ['exhausted', 'slowed', 'disoriented', 'surprised', 'dead'].map((s) => [s, { label: s }]),
      ),
    },
  });
  vi.stubGlobal('Hooks', { on: (name: string, callback: Hook) => hooks.set(name, callback) });
  vi.stubGlobal('ui', { notifications: { warn } });
  vi.stubGlobal('ChatMessage', { create: created });
  vi.stubGlobal(
    'fromUuid',
    vi.fn(async (uuid: string) => (uuid === EFFECTS_TABLE_UUID ? table : null)),
  );
  injuryEffect.register();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('flèche « Apply Injury »', () => {
  it('met l’état dans la blessure, note son type et poste la carte avec la visibilité d’origine', async () => {
    const source = message();
    const item = await apply({ source });

    expect(item.data).toMatchObject({
      img: 'vicious_injury.webp',
      'system.type': 'vicious_injury',
      'system.duration.initial': 12,
      'system.description.value': 'résultat',
      [`flags.${ID}.injuryEffect`]: source.id,
    });
    expect(item.createEmbeddedDocuments).toHaveBeenCalledExactlyOnceWith(
      'ActiveEffect',
      [
        {
          _id: 'condexhausted000',
          name: 'exhausted',
          img: 'exhausted.svg',
          statuses: ['exhausted'],
          transfer: true,
          system: { isStackable: true, stacks: 2 },
        },
      ],
      { keepId: true },
    );
    expect(created).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        speaker: { actor: 'a' },
        whisper: ['gm'],
        blind: true,
        rolls: [expect.objectContaining({ total: 3 })],
        flags: { [ID]: { injuryEffect: { source: source.id } } },
      }),
    );
    expect(card().content).toContain(`exhausted (-2), ${KEY}.days {"days":"12"}`);
  });

  it('un état non cumulable n’a pas de niveaux', async () => {
    total = 4;
    const item = await apply();
    expect(item.effects[0]).toMatchObject({ statuses: ['slowed'] });
    expect(item.effects[0]).not.toHaveProperty('system');
  });

  it.each([8, 12])('tirage %i : la blessure sans état', async (value) => {
    total = value;
    const item = await apply();
    expect(item.effects).toEqual([]);
    expect(card().content).toContain('résultat');
  });

  it('ne pose pas un état dont le personnage est immunisé', async () => {
    const item = await apply({ who: actor({ immune: true }) });
    expect(item.effects).toEqual([]);
    expect(card().content).not.toContain('exhausted');
  });

  it('dit qu’une blessure est permanente', async () => {
    const item = await apply({ source: message('permanent_injury'), item: injury(0) });
    expect(item.data['system.type']).toBe('permanent_injury');
    expect(card().content).toContain(`${KEY}.permanent`);
  });

  it('la mort : l’état Dead dans la blessure, sans jet d’effet', async () => {
    const item = await apply({ source: message('death'), item: injury(0) });
    expect(item.data['system.type']).toBe('death');
    expect(table!.draw).not.toHaveBeenCalled();
    expect(item.effects).toEqual([expect.objectContaining({ statuses: ['dead'], transfer: true })]);
    expect(card().content).toContain('dead');
    expect(card().rolls).toBeUndefined();
  });

  it('une seule blessure par carte : deux clics, puis une blessure déjà là', async () => {
    const source = message();
    expect(admit(source)).toBe(true);
    expect(admit(source)).toBe(false);
    const item = await apply({ source });
    expect(admit(source, actor({ items: [item] }))).toBe(false);
    expect(warn).toHaveBeenCalledWith(`${KEY}.alreadyAdded {}`);
    // Retirée de la fiche, elle peut être ajoutée à nouveau.
    expect(admit(source)).toBe(true);
  });

  it('désactivée, laisse faire le système', async () => {
    enabled = false;
    const source = message();
    expect(admit(source)).toBe(true);
    expect(admit(source)).toBe(true);
    const item = await apply({ source });
    expect(item.update).not.toHaveBeenCalled();
    expect(created).not.toHaveBeenCalled();
  });

  it('prévient si la table est introuvable ou l’écriture échoue', async () => {
    table = null;
    await apply();
    expect(warn).toHaveBeenCalledWith(`${KEY}.noTable {}`);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const item = injury();
    item.update.mockRejectedValue(new Error('refus'));
    await apply({ item });
    expect(warn).toHaveBeenCalledWith(`${KEY}.failed {}`);
    expect(created).not.toHaveBeenCalled();
  });
});

describe('Surprised au choix de la table', () => {
  const effect = (disabled: boolean) => {
    const self = {
      disabled,
      statuses: new Set(['surprised']),
      update: vi.fn(async (data: { disabled: boolean }) => {
        self.disabled = data.disabled;
      }),
    };
    return self;
  };
  const fighter = (disabled: boolean) => {
    const owned = effect(disabled);
    return { owned, actor: { uuid: 'Actor.a', items: [{ type: 'injury', effects: [owned] }] } };
  };
  const fire = async (name: string, ...args: unknown[]) => {
    hooks.get(name)!(...args);
    await settle();
  };

  it('en mode combat, pose l’état désactivé et le dit sur la carte', async () => {
    total = 7;
    mode = 'combat';
    const item = await apply();
    expect(item.effects[0]).toMatchObject({ statuses: ['surprised'], disabled: true });
    expect(card().content).toContain(`${KEY}.atCombat`);
  });

  it('le laisse actif pour qui attend un combat pas commencé, ou tant que dure la blessure', async () => {
    total = 7;
    expect((await apply()).effects[0]).toMatchObject({ disabled: false });
    mode = 'combat';
    combats.push({ started: false, combatants: [{ actor: { uuid: 'Actor.a' } }] });
    expect((await apply()).effects[0]).toMatchObject({ disabled: false });
  });

  it('s’active à l’entrée en combat et se lève à la fin du tour, du round ou du combat', async () => {
    mode = 'combat';
    const { owned, actor: who } = fighter(true);
    const combatants = [{ id: 'c1', actor: who }];
    const combat = { combatants: Object.assign(combatants, { get: () => combatants[0] }) };
    const turn = (round: number, combatantId: string | null) => ({ round, combatantId });

    await fire('createCombatant', { actor: who });
    expect(owned.disabled).toBe(false);
    // Le début du combat et le début de son tour ne le lèvent pas.
    await fire('combatTurnChange', combat, turn(0, null), turn(1, null));
    await fire('combatTurnChange', combat, turn(1, null), turn(1, 'c1'));
    expect(owned.disabled).toBe(false);
    await fire('combatTurnChange', combat, turn(1, 'c1'), turn(1, null));
    expect(owned.disabled).toBe(true);

    for (const end of [
      () => fire('combatTurnChange', combat, turn(1, null), turn(2, null)),
      () => fire('deleteCombat', combat),
    ]) {
      await fire('createCombatant', { actor: who });
      await end();
      expect(owned.disabled).toBe(true);
    }
  });

  it('se lève au début du combat pour qui y était déjà, sans toucher aux autres objets', async () => {
    mode = 'combat';
    const { owned, actor: who } = fighter(true);
    const other = effect(true);
    who.items.push({ type: 'talent', effects: [other] });
    await fire('combatStart', { combatants: [{ actor: who }] });
    expect([owned.disabled, other.disabled]).toEqual([false, true]);
  });

  it('tant que dure la blessure, les combats ne le touchent pas', async () => {
    const { owned, actor: who } = fighter(false);
    await fire('deleteCombat', { combatants: [{ actor: who }] });
    expect(owned.disabled).toBe(false);
  });
});

describe('réglage et textes', () => {
  it('est une fonction du registre, activée par défaut', () => {
    expect(features['injuryEffect']).toBe(injuryEffect);
    const [, , data] = vi.mocked(game.settings!.register).mock.calls[0]!;
    expect(data).toMatchObject({ type: Boolean, default: true, scope: 'world' });
  });

  it('a ses textes dans les deux langues', () => {
    const keys = [
      ...['title', 'days', 'permanent', 'alreadyAdded', 'noTable', 'failed', 'atCombat'].map(
        (k) => `${KEY}.${k}`,
      ),
      `${ID}.settings.injuryEffect.name`,
      `${ID}.settings.injuryEffect.hint`,
    ];
    for (const lang of [en, fr]) {
      for (const key of keys) expect(lang).toHaveProperty([key]);
    }
  });
});

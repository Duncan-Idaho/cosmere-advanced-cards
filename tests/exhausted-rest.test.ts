// @vitest-environment jsdom
// Exhausted baisse de 1 au repos long (#97) : le hook `cosmere-rpg.rest` joué sur des doublures.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as conditions from '../src/features/conditions';

let hooks: Map<string, (...args: unknown[]) => unknown>;
let settings: Map<string, unknown>;
let created: { content: string; whisper: string[] }[];

function effect(stacks: number | null, onActor = true) {
  const e = {
    statuses: new Set(['exhausted']),
    system: { stacks },
    removed: false,
    update: vi.fn(async (data: Record<string, number>) => {
      e.system.stacks = data['system.stacks']!;
    }),
    delete: vi.fn(async () => {
      e.removed = true;
    }),
    onActor,
  };
  return e;
}

function actor(...effects: ReturnType<typeof effect>[]) {
  return {
    name: 'Kal',
    get effects() {
      return effects.filter((e) => e.onActor && !e.removed);
    },
    get appliedEffects() {
      return effects.filter((e) => !e.removed);
    },
    statuses: new Set<string>(),
    testUserPermission: (user: { id: string }) => user.id === 'owner',
  };
}

const rest = async (a: unknown, type: string) => {
  hooks.get('cosmere-rpg.rest')!(a, type);
  await vi.waitFor(() => undefined);
  await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  hooks = new Map();
  settings = new Map();
  created = [];
  vi.stubGlobal('game', {
    i18n: {
      format: (key: string, data: Record<string, string>) =>
        ((en as Record<string, string>)[key] ?? key).replace(
          /\{(\w+)\}/g,
          (_, n: string) => data[n]!,
        ),
      localize: (key: string) => key,
    },
    users: [{ id: 'owner' }, { id: 'other' }],
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        settings.set(key, data.default),
      get: (_: string, key: string) => settings.get(key),
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
  });
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: (typeof created)[number]) => void created.push(data),
  });
  conditions.register();
});

describe('Exhausted au repos long', () => {
  it('[-2] : [-1], puis retiré au second repos', async () => {
    const e = effect(2);
    const a = actor(e);
    await rest(a, 'long');
    expect(e.system.stacks).toBe(1);
    expect(created[0]!.content).toContain('-1');
    expect(created[0]!.whisper).toEqual(['owner']);
    await rest(a, 'long');
    expect(e.delete).toHaveBeenCalledOnce();
    expect(created[1]!.content).toContain('removed');
  });

  it('repos court : rien', async () => {
    const e = effect(2);
    await rest(actor(e), 'short');
    expect(e.update).not.toHaveBeenCalled();
    expect(created).toHaveLength(0);
  });

  it('réglage « États » coupé : rien', async () => {
    settings.set('conditions', false);
    const e = effect(2);
    await rest(actor(e), 'long');
    expect(e.update).not.toHaveBeenCalled();
    expect(created).toHaveLength(0);
  });

  it('plusieurs effets : le plus gros posé sur l’acteur ; celui d’un objet reste', async () => {
    const small = effect(1);
    const big = effect(3);
    const item = effect(5, false);
    await rest(actor(small, big, item), 'long');
    expect(big.system.stacks).toBe(2);
    expect(small.delete).not.toHaveBeenCalled();
    expect(item.update).not.toHaveBeenCalled();
  });

  it('sans effet direct : rien', async () => {
    await rest(actor(effect(2, false)), 'long');
    expect(created).toHaveLength(0);
  });
});

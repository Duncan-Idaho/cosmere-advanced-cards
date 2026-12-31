// Doublure du socle : ses vraies règles (définitions des états et des postures, calcul d'un jet, distances), sur des
// personnages et des jetons réduits à ce que les essais en disent.
import { STANCES } from 'cosmere-enhanced-system/src/stances/definitions';
import { fingerprint } from 'cosmere-enhanced-system/src/catalog/fingerprint';
import { computeActorData, type AppliedEffect } from 'cosmere-enhanced-system/src/data/compute';
import {
  squares,
  writtenReach,
  mentionsRange,
} from 'cosmere-enhanced-system/src/positions/geometry';
import { resolveRoll } from 'cosmere-enhanced-system/src/rolls/resolve';
import cesEn from 'cosmere-enhanced-system/lang/en.json';
import { vi } from 'vitest';
import type { CosmereEnhancedSystemApi } from '../src/ces';

export interface FakeActor {
  uuid: string;
  statuses?: Set<string>;
  /** Les niveaux d'Exhausted, par effet. */
  exhausted?: number[];
  stance?: string | undefined;
  items?: Iterable<{ name: string; system: { id?: string | undefined; modality?: string | null } }>;
  reach?: number;
  getActiveTokens?(): FakeToken[];
}

export interface FakeToken {
  uuid: string;
  x: number;
  y: number;
  disposition?: number;
  hidden?: boolean;
  actor: FakeActor | null;
}

const translate = (key: string, data: Record<string, string> = {}) => {
  const found = key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], cesEn);
  return (typeof found === 'string' ? found : key).replace(/\{(\w+)\}/g, (_, name) => data[name]!);
};

const SPEEDS = { walk: 25, swim: 0, fly: 0 };

const effect = (uuid: string, status: string, level = 1): AppliedEffect => ({
  uuid: `${uuid}.${status}.${level}`,
  // Comme le socle : la valeur est dans le nom de l'effet.
  name: `${status[0]!.toUpperCase()}${status.slice(1)}${status === 'exhausted' ? ` [-${level}]` : ''}`,
  item: null,
  statuses: [status as never],
  level,
  defined: false,
  own: {},
});

const stanceOf = ({ stance }: FakeActor) => (stance && stance !== 'end-stance' ? stance : null);

function dataOf(actor: FakeActor) {
  const effects = [...(actor.statuses ?? [])].map((status) => effect(actor.uuid, status));
  effects.push(...(actor.exhausted ?? []).map((level) => effect(actor.uuid, 'exhausted', level)));
  const stance = stanceOf(actor);
  const own = stance && STANCES[fingerprint(stance)];
  if (stance && own) {
    const name = [...(actor.items ?? [])].find(({ system }) => system.id === stance)?.name;
    const base = effect(actor.uuid, 'stance');
    effects.push({
      ...base,
      name: name ?? stance,
      statuses: [],
      defined: true,
      own,
      key: `stance:${stance}`,
    });
  }
  return computeActorData(effects, SPEEDS, translate);
}

interface FakeItem {
  type?: string;
  system: {
    id?: string;
    attack?: { type?: string };
    damage?: { type?: string | null };
    description?: { value?: string | null };
    skillTest?: { opportunity?: number | null };
  };
  parent?: { system?: { attack?: { type?: string } } } | null;
}

export function cesDouble() {
  /** Les jetons que l'essai connaît, par UUID ; les cibles du joueur en sont. */
  const tokens = new Map<string, FakeToken>();
  const box = ({ x, y }: FakeToken) => ({ x, y, z: 0, width: 1, height: 1 });
  const feet = (a: FakeToken, b: FakeToken) => squares(box(a), box(b)) * 5;
  const around =
    (accepts: (a: number, b: number) => boolean) =>
    (ref: unknown, limit = 5) => {
      const self = ref as FakeToken;
      return [...tokens.values()]
        .filter(
          (other) =>
            other.uuid !== self.uuid &&
            !other.hidden &&
            other.actor &&
            !other.actor.statuses?.has('dead') &&
            accepts(self.disposition ?? 0, other.disposition ?? 0) &&
            feet(self, other) <= limit,
        )
        .map(({ uuid }) => uuid);
    };

  const api = {
    version: '1.17.0',
    data: (actor: unknown) => dataOf(actor as FakeActor),
    stance: (actor: unknown) => stanceOf(actor as FakeActor),
    states: {
      has: vi.fn(
        (actor: unknown, status: string) =>
          !!(actor as FakeActor).statuses?.has(status) ||
          (status === 'exhausted' && !!(actor as FakeActor).exhausted?.length),
      ),
      get: vi.fn(),
      apply: vi.fn(async (): Promise<unknown> => ({ ok: true, change: {} })),
      remove: vi.fn(async (): Promise<unknown> => ({ ok: true, change: {} })),
      restore: vi.fn(async (): Promise<unknown> => ({ ok: true, change: {} })),
    },
    rules: {
      mode: vi.fn((): 'manual' | 'auto' => 'manual'),
      run: vi.fn(async (): Promise<unknown> => ({ phase: 'done' })),
    },
    catalog: { find: vi.fn((): unknown => null) },
    infusions: {
      by: vi.fn((): unknown[] => []),
      get: vi.fn((): unknown => null),
      pending: vi.fn((): Record<string, unknown> => ({})),
      infuse: vi.fn(async (): Promise<unknown> => ({ ok: true })),
      reinfuse: vi.fn(async (): Promise<unknown> => ({ ok: true })),
      refuse: vi.fn(async (): Promise<unknown> => ({ ok: true })),
      recover: vi.fn(async (): Promise<unknown> => ({ ok: true })),
      move: vi.fn(async (): Promise<unknown> => ({ ok: true })),
      end: vi.fn(async (): Promise<unknown> => ({ ok: true })),
    },
    turns: { on: vi.fn(), current: vi.fn((): unknown => null) },
    positions: {
      reach: (actor: unknown) => (actor as FakeActor).reach ?? 5,
      distance: (a: unknown, b: unknown) => feet(a as FakeToken, b as FakeToken),
      enemiesWithin: around((a, b) => a * b === -1),
      alliesWithin: around((a, b) => a === b && Math.abs(a) === 1),
    },
    rolls: {
      costs: (actor: unknown, item: unknown) =>
        dataOf(actor as FakeActor)
          .costs.filter(({ items }) => !items || items.includes((item as FakeItem).system.id ?? ''))
          .sort((a, b) => Number(!!a.last) - Number(!!b.last)),
      resolve(context: {
        actor: unknown;
        skill?: string | null;
        item?: unknown;
        targets?: string[];
        token?: string | null;
      }) {
        const actor = context.actor as FakeActor;
        const item = context.item as FakeItem | null | undefined;
        const attacker =
          (context.token && tokens.get(context.token)) || actor.getActiveTokens?.()[0] || null;
        const type = item?.parent?.system?.attack?.type ?? item?.system.attack?.type;
        const text = item?.system.description?.value ?? '';
        const attack =
          !item || item.system.damage?.type === 'heal'
            ? null
            : ((type as 'melee' | 'ranged' | undefined) ?? 'unknown');
        return resolveRoll(
          dataOf(actor).rolls,
          {
            skill: context.skill ?? null,
            attribute: null,
            attack,
            item: item?.system.id ?? null,
            opportunity: item?.system.skillTest?.opportunity ?? null,
            doubtful: attack === 'unknown' && mentionsRange(text) && writtenReach(text) === null,
          },
          (context.targets ?? []).map((uuid) => {
            const token = tokens.get(uuid)!;
            return {
              uuid,
              grants: dataOf(token.actor!).grants,
              hidden: !!token.hidden,
              inReach: !attacker || feet(attacker, token) <= 5,
            };
          }),
        );
      },
    },
  };
  return {
    api,
    tokens,
    /** Ce que `game.modules` doit rendre. */
    modules: {
      get: (id: string) =>
        id === 'cosmere-enhanced-system' ? { active: true, api: api as never } : undefined,
    },
    as: () => api as unknown as CosmereEnhancedSystemApi,
  };
}

export type CesDouble = ReturnType<typeof cesDouble>;

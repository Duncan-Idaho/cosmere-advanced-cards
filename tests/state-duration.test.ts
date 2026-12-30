// @vitest-environment jsdom
// Fin des états à durée (#141) : le message de fin et son annulation.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import type { StateChange } from '../src/ces';
import * as feature from '../src/features/state-duration';
import { onStateChange } from '../src/features/state-duration/message';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';

let ces: CesDouble;
let generation: number;
let created: { content: string; whisper: string[]; flags: Record<string, never> }[];
let documents: Map<string, object>;
let combats: object[];

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

const effects = new Map<string, object>();
const actor = (uuid: string, name: string) => ({
  uuid,
  name,
  type: 'character',
  isOwner: true,
  effects,
  testUserPermission: () => true,
});
const hero = actor('Actor.hero', 'Kal');
const foe = actor('Actor.foe', 'Vorin');

beforeEach(() => {
  ces = cesDouble();
  generation = 14;
  created = [];
  effects.clear();
  documents = new Map<string, object>([
    [hero.uuid, hero],
    [foe.uuid, foe],
  ]);
  combats = [];
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('CONFIG', {
    COSMERE: { statuses: { slowed: { label: 'Slowed' } } },
  });
  vi.stubGlobal('Hooks', { call: () => true, on: () => {} });
  vi.stubGlobal('ChatMessage', {
    create: async (data: (typeof created)[number]) => void created.push(data),
    getSpeaker: () => ({}),
  });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn(), info: vi.fn() } });
  vi.stubGlobal('game', {
    get release() {
      return { generation };
    },
    user: { id: 'me', isGM: true, targets: new Set([{ actor: foe }]) },
    users: Object.assign([{ id: 'me', isGM: true }], { activeGM: {} }),
    get combats() {
      return combats;
    },
    modules: ces.modules,
    i18n: {
      localize: (key: string) => text(key),
      format: (key: string, data: Record<string, string>) => text(key, data),
    },
    settings: { get: () => true, register: vi.fn() },
  });
});

afterEach(() => vi.unstubAllGlobals());

const change = (extra: Partial<StateChange> = {}) =>
  ({
    actor: foe.uuid,
    status: 'slowed',
    change: 'removed',
    before: { origin: { uuid: 'Item.a', name: 'Entrave' } },
    after: null,
    isActive: false,
    reason: { rule: 'duration' },
    user: 'me',
    undo: { type: 'restoreState', actor: foe.uuid, effect: { _id: 'e', name: 'Slowed' } },
    ...extra,
  }) as unknown as StateChange;

const paragraphs = (content: string) =>
  [...new DOMParser().parseFromString(content, 'text/html').querySelectorAll('p')].map(
    (p) => p.textContent,
  );

describe('le message de fin', () => {
  it('est écrit par qui a fait le changement, pour une durée finie seulement', async () => {
    await onStateChange(change({ user: 'other' }));
    await onStateChange(change({ reason: { rule: 'manual' } }));
    expect(created).toEqual([]);
    await onStateChange(change());
    expect(created).toHaveLength(1);
    expect(paragraphs(created[0]!.content)).toEqual(['Slowed ends on Vorin.', 'From Entrave.']);
    expect(created[0]!.whisper).toEqual([]);
  });

  it('dit l’état qui reste par une autre source, et l’effet d’un objet suspendu', async () => {
    await onStateChange(change({ change: 'suspended', isActive: true, before: null, undo: null }));
    expect(paragraphs(created[0]!.content)).toEqual([
      text(`${ID}.stateDuration.message.suspended`, { status: 'Slowed', name: 'Vorin' }),
      'Vorin is still Slowed from another source.',
    ]);
  });

  it('pour un combattant caché, va à ses propriétaires', async () => {
    combats = [
      {
        id: 'c',
        started: true,
        combatants: [{ id: 'x', hidden: true, actor: { uuid: foe.uuid } }],
      },
    ];
    await onStateChange(change());
    expect(created[0]!.whisper).toEqual(['me']);
  });

  const draw = (data: (typeof created)[number]) => {
    const html = document.createElement('div');
    html.innerHTML = data.content;
    feature.onRenderCard(
      {
        isContentVisible: true,
        getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
      } as never,
      html,
    );
    return html.querySelector<HTMLButtonElement>('button.cac-state-undo');
  };

  it('offre d’annuler tant que l’état n’est pas revenu', async () => {
    await onStateChange(change());
    const button = draw(created[0]!)!;
    expect(button.disabled).toBe(false);
    button.click();
    expect(ces.api.states.restore).toHaveBeenCalledWith(change().undo);
    effects.set('e', { statuses: new Set(), system: {} });
    expect(draw(created[0]!)!.disabled).toBe(true);
  });
});

it('active en Foundry 13 comme en 14 : le socle y compte aussi les durées', () => {
  expect(feature.isActive()).toBe(true);
  generation = 13;
  expect(feature.isActive()).toBe(true);
});

it('les textes ont les mêmes clés en anglais et en français', () => {
  const keys = (texts: object) =>
    Object.keys(texts)
      .filter((key) => key.includes('stateDuration'))
      .sort();
  expect(keys(fr)).toEqual(keys(en));
});

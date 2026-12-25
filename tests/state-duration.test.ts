// @vitest-environment jsdom
// Durée des états (#141) : les fins proposées, les états qui ont un bouton, le bouton et le message de fin.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import type { EffectTemplate, StateChange } from '../src/ces';
import * as feature from '../src/features/state-duration';
import {
  endOptions,
  ENDS,
  endsFor,
  suggestedEnd,
  timedTemplates,
  type Seats,
} from '../src/features/state-duration/ends';
import { onStateChange } from '../src/features/state-duration/message';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';

const seats: Seats = { running: 'cRun', caster: 'cCaster', targets: ['cA', 'cB'] };
const none: Seats = { running: null, caster: null, targets: [null] };

const template = (extra: Partial<EffectTemplate> = {}): EffectTemplate => ({
  status: 'slowed',
  target: 'targets',
  on: 'use',
  ...extra,
});

describe('les fins proposées', () => {
  it('toutes pendant une rencontre où chacun est combattant', () => {
    expect(endsFor(seats, true, false)).toEqual([...ENDS]);
  });

  it('ni « de la cible » pour soi, ni tour sans combattant, ni rencontre hors rencontre', () => {
    expect(endsFor(seats, true, true)).not.toContain('targetEnd');
    expect(endsFor(none, false, false)).toEqual(['scene']);
    expect(endsFor({ ...seats, running: null, targets: ['cA', null] }, true, false)).toEqual([
      'casterStart',
      'casterEnd',
      'combat',
      'scene',
    ]);
  });

  it('disent à l’API la durée et de qui les tours comptent', () => {
    expect(endOptions('thisTurn', seats, 1)).toEqual({
      duration: { value: 0, units: 'turns', expiry: 'turnEnd' },
      start: { combatant: 'cRun' },
    });
    expect(endOptions('casterStart', seats, 1)).toEqual({
      duration: { value: 1, units: 'turns', expiry: 'turnStart' },
      start: { combatant: 'cCaster' },
    });
    expect(endOptions('targetEnd', seats, 1)).toEqual({
      duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
      start: { combatant: 'cB' },
    });
    expect(endOptions('combat', seats, 0)).toEqual({ duration: { expiry: 'combatEnd' } });
    expect(endOptions('scene', seats, 0)).toEqual({
      duration: { expiry: 'cosmere-enhanced-system.sceneEnd' },
    });
  });

  it('proposent d’abord celle que le pouvoir dit', () => {
    const said = (duration: EffectTemplate['duration'], extra: Partial<EffectTemplate> = {}) =>
      suggestedEnd(template({ duration, ...extra }), ENDS);
    expect(said({ value: 1, units: 'turns', expiry: 'turnEnd' })).toBe('targetEnd');
    expect(said({ value: 1, units: 'turns', expiry: 'turnEnd' }, { turnOf: 'origin' })).toBe(
      'casterEnd',
    );
    expect(said({ value: null, expiry: 'turnStart' }, { target: 'self' })).toBe('casterStart');
    expect(said({ value: 0, units: 'turns', expiry: 'turnEnd' })).toBe('thisTurn');
    expect(said({ expiry: 'cosmere-enhanced-system.sceneEnd' })).toBe('scene');
    expect(said({ value: 1, units: 'minutes' })).toBe('thisTurn');
    expect(suggestedEnd(template({ duration: { expiry: 'combatEnd' } }), ['scene'])).toBe('scene');
  });

  it('un bouton par état posé ; ni Afflicted, ni état à fin propre, ni valeur inconnue', () => {
    const value = { attribute: 'str', amount: 1 };
    expect(
      timedTemplates([
        template(),
        template(),
        template({ status: 'prone' }),
        template({ status: 'exhausted' }),
        template({ status: 'afflicted', value: { formula: '1d4', damageType: 'vital' } }),
        template({ status: 'depleted' }),
        template({ status: 'enhanced', value }),
        { target: 'self', on: 'use' },
      ]).map(({ status }) => status),
    ).toEqual(['slowed', 'enhanced']);
  });
});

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
        actorSource: null,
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

describe('le bouton de la carte', () => {
  const item = { uuid: 'Item.a', name: 'Entrave', system: {} };
  let answer: string | null;

  const card = () => {
    const html = document.createElement('div');
    html.innerHTML = '<div class="chat-card"></div>';
    feature.onRenderCard(
      {
        id: 'm',
        isContentVisible: true,
        actorSource: { ...hero, items: { get: () => item } },
        itemSource: item,
        hasSkillTest: false,
        d20Rolls: [],
        damageRolls: [],
        getFlag: (scope: string, key: string) =>
          scope === 'cosmere-rpg' && key === 'message.item' ? item.uuid : undefined,
      } as never,
      html,
    );
    return [...html.querySelectorAll<HTMLButtonElement>('button.cac-duration')];
  };

  beforeEach(() => {
    answer = 'targetEnd';
    ces.api.catalog.find.mockReturnValue({ applies: [template()] });
    combats = [
      {
        id: 'c',
        started: true,
        combatants: [
          { id: 'h', hidden: false, actor: { uuid: hero.uuid } },
          { id: 'f', hidden: false, actor: { uuid: foe.uuid } },
        ],
      },
    ];
    vi.stubGlobal('foundry', {
      applications: { api: { DialogV2: { wait: async () => answer } } },
    });
    ces.api.states.apply.mockResolvedValue({ ok: true, change: { after: { effect: 'new' } } });
    ces.api.states.get.mockReturnValue({
      instances: [
        {
          effect: 'new',
          removable: true,
          origin: { uuid: item.uuid },
          value: null,
          duration: { value: null, expiry: null },
        },
        {
          effect: 'old',
          removable: true,
          origin: { uuid: item.uuid },
          value: null,
          duration: { value: null, expiry: null },
        },
        {
          effect: 'other',
          removable: true,
          origin: { uuid: 'Item.b' },
          value: null,
          duration: { value: null, expiry: null },
        },
      ],
    });
  });

  const click = async () => {
    card()[0]!.click();
    await new Promise((done) => setTimeout(done, 0));
  };

  it('pose l’état avec la fin choisie, et retire ce que le même pouvoir avait posé', async () => {
    expect(card().map((button) => button.textContent?.trim())).toEqual(['Slowed: duration…']);
    await click();
    expect(ces.api.states.apply).toHaveBeenCalledWith(
      foe,
      'slowed',
      expect.objectContaining({
        origin: item.uuid,
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        start: { combatant: 'f' },
      }),
    );
    expect(ces.api.states.remove).toHaveBeenCalledOnce();
    expect(ces.api.states.remove).toHaveBeenCalledWith(foe, 'old', expect.anything());
  });

  it('posé avec une fin, la carte de règle du même usage n’a plus rien à poser', () => {
    const request = {
      rule: 'action.use' as const,
      actor: hero.uuid,
      data: { item: item.uuid, targets: [foe.uuid] },
    };
    documents.set(item.uuid, item);
    expect(feature.coversRequest(request)).toBe(false);
    ces.api.states.get.mockReturnValue({
      instances: [{ origin: { uuid: item.uuid }, duration: { value: null, expiry: 'turnEnd' } }],
    });
    expect(feature.coversRequest(request)).toBe(true);
    generation = 13;
    expect(feature.coversRequest(request)).toBe(false);
  });

  it('fenêtre fermée : rien', async () => {
    answer = null;
    await click();
    expect(ces.api.states.apply).not.toHaveBeenCalled();
  });

  it('éteinte en Foundry 13 : ni bouton, ni message', () => {
    expect(feature.isActive()).toBe(true);
    generation = 13;
    expect(feature.isActive()).toBe(false);
  });
});

it('les textes ont les mêmes clés en anglais et en français', () => {
  const keys = (texts: object) =>
    Object.keys(texts)
      .filter((key) => key.includes('stateDuration'))
      .sort();
  expect(keys(fr)).toEqual(keys(en));
});

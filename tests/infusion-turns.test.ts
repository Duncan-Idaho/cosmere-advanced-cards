// @vitest-environment jsdom
// Les infusions au fil des tours (#167) : la carte du début de tour, ses boutons, le compte rendu, les fins, la gratuité.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import type { Infusion, InfusionChange, RuleEvent, TurnEvent } from '../src/ces';
import { drawTurnCard, onEnd, onTurn, onUpkeep } from '../src/features/infusions/turn';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';
const CES = 'cosmere-enhanced-system';

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

interface Data {
  content: string;
  whisper: string[];
  flags: Record<string, Record<string, unknown>>;
}

let ces: CesDouble;
let messages: ReturnType<typeof message>[];
let documents: Map<string, object>;
let infusions: Infusion[];
let user: { id: string; isGM: boolean };

let count = 0;
function message(data: Data, gm = true) {
  return {
    id: `msg${count++}`,
    data,
    author: { isGM: gm },
    isContentVisible: true,
    getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
  };
}

const flags = new Map<string, unknown>();
const actor = (id: string, name: string, type: string, owners: string[]) => ({
  documentName: 'Actor',
  uuid: `Actor.${id}`,
  name,
  type,
  items: [{ system: { id: 'ces-reinfuse' } }],
  system: { resources: { inv: { value: 2, max: 5 } } },
  get isOwner() {
    return user.isGM || owners.includes(user.id);
  },
  testUserPermission: ({ id: one }: { id: string }) => owners.includes(one),
  getFlag: (_: string, key: string) => flags.get(key),
  setFlag: vi.fn(async (_: string, key: string, value: unknown) => void flags.set(key, value)),
  useItem: vi.fn(async () => null),
});

let hero: ReturnType<typeof actor>;
let guard: ReturnType<typeof actor>;

const infusion = (id: string, points: number | null, more: Partial<Infusion> = {}): Infusion =>
  ({
    id,
    author: 'Actor.hero',
    surge: 'adh',
    target: points === null ? 'self' : 'location',
    points,
    upkeep: {},
    last: null,
    ...(points !== null && { location: 'la porte' }),
    carrier: { type: 'character', uuid: 'Actor.hero', name: 'Kal' },
    ...more,
  }) as unknown as Infusion;

beforeEach(() => {
  ces = cesDouble();
  messages = [];
  flags.clear();
  user = { id: 'me', isGM: false };
  hero = actor('hero', 'Kal', 'character', ['me']);
  guard = actor('guard', 'Garde', 'adversary', []);
  documents = new Map<string, object>([hero, guard].map((one) => [one.uuid, one]));
  infusions = [infusion('door', 1), infusion('self', null)];
  ces.api.infusions.by.mockImplementation(() => infusions);
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    modules: ces.modules,
    users: Object.assign(
      [
        { id: 'gm', isGM: true },
        { id: 'me', isGM: false },
      ],
      { activeGM: { isSelf: true } },
    ),
    combats: new Map([['fight', { combatant: { actor: { uuid: 'Actor.hero' } } }]]),
    messages: {
      get contents() {
        return messages;
      },
    },
    packs: new Map(),
  });
  vi.stubGlobal('CONFIG', { COSMERE: { skills: { adh: { label: 'Adhesion' } } } });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: Data) => void messages.push(message(data)),
  });
});

afterEach(() => vi.unstubAllGlobals());

const request = (data: object = {}, author = 'Actor.hero') => ({
  rule: 'infusion.upkeep' as const,
  actor: author,
  combat: 'fight',
  data: { round: 2, infusions: ['door', 'self'], ...data },
});
const rule = (phase: 'due' | 'done', data: object = {}, author = 'Actor.hero') =>
  ({
    rule: 'infusion.upkeep',
    phase,
    request: request(data, author),
    label: 'Kal: spent.',
  }) as unknown as RuleEvent;
const turn = (round = 2) =>
  ({ step: 'turnStart', combat: 'fight', round, actor: 'Actor.hero' }) as TurnEvent;

function render(index = messages.length - 1): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = messages[index]!.data.content;
  drawTurnCard(messages[index] as never, html);
  return html;
}
const lines = (html: HTMLElement) =>
  [...html.querySelectorAll('p')].map((p) => p.firstChild!.textContent);
const button = (html: HTMLElement, name: string) =>
  html.querySelector<HTMLButtonElement>(`.cac-infusion-${name}`);
const click = async (element: HTMLButtonElement) => {
  element.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('la carte du début de tour', () => {
  it('liste ce que l’auteur maintient, avec ses boutons, et reprend la demande annoncée', async () => {
    await onUpkeep(rule('due'));
    expect(messages).toHaveLength(0);
    await onTurn(turn());
    expect(messages[0]!.data.whisper).toEqual(['gm', 'me']);
    const html = render();
    expect(lines(html)).toEqual([
      'Infusions of Kal',
      'Adhesion · la porte · 1 Investiture · ends on spending',
      'Adhesion · on self',
      text(`${ID}.infusions.turn.hint`),
    ]);
    await click(button(html, 'spend')!);
    expect(ces.api.rules.run).toHaveBeenCalledWith(request());
    await click(button(html, 'stop')!);
    expect(ces.api.infusions.end).toHaveBeenCalledWith('self');
    await click(button(html, 'reinfuse')!);
    expect(hero.useItem).toHaveBeenCalledWith(hero.items[0]);
  });

  it('une infusion finie depuis l’annonce ne reste pas dans la demande', async () => {
    await onUpkeep(rule('due'));
    await onTurn(turn());
    infusions = [infusions[0]!];
    await click(button(render(), 'spend')!);
    expect(ces.api.rules.run).toHaveBeenCalledWith(request({ infusions: ['door'] }));
  });

  it('sans rien à dépenser, n’a pas de bouton « Dépenser » ; déjà dépensé, le grise', async () => {
    await onTurn(turn());
    expect(button(render(), 'spend')).toBeNull();
    await onUpkeep(rule('due', { round: 3 }));
    await onTurn(turn(3));
    infusions = [infusion('door', 1, { last: { combat: 'fight', round: 3, time: null } })];
    expect(button(render(), 'spend')!.disabled).toBe(true);
  });

  it('ne vient ni deux fois dans un round, ni en auto, ni sans infusion ; l’ancienne perd ses boutons', async () => {
    await onTurn(turn());
    await onTurn(turn());
    await onTurn(turn(3));
    expect(messages).toHaveLength(2);
    expect(button(render(0), 'reinfuse')).toBeNull();
    ces.api.rules.mode.mockReturnValue('auto');
    await onTurn(turn(4));
    ces.api.rules.mode.mockReturnValue('manual');
    infusions = [];
    await onTurn(turn(5));
    expect(messages).toHaveLength(2);
  });

  it('d’un adversaire, au MJ seul', async () => {
    await onUpkeep(rule('due', { death: true }, 'Actor.guard'));
    expect(messages[0]!.data.whisper).toEqual(['gm']);
  });
});

describe('la gratuité à juger', () => {
  it('propose de dépenser ou de la dire gratuite', async () => {
    await onUpkeep(rule('due', { ask: true, infusions: ['door'] }));
    const html = render();
    await click(button(html, 'free')!);
    expect(button(render(), 'spend')!.disabled).toBe(true);
    expect(ces.api.rules.run).not.toHaveBeenCalled();
  });
});

const ending = (gone: Infusion, by: string) =>
  ({
    change: 'ended',
    before: gone,
    after: null,
    reason: { rule: by },
    user: 'gm',
  }) as unknown as InfusionChange;

describe('le compte rendu et les fins', () => {
  it('dit ce qui reste et ce qui a fini, en une carte', async () => {
    vi.useFakeTimers();
    const gone = infusions[0]!;
    infusions = [infusion('self', null)];
    const late = onEnd(ending(gone, 'infusion.upkeep'));
    await onUpkeep(rule('done'));
    await vi.runAllTimersAsync();
    await late;
    vi.useRealTimers();
    expect(messages).toHaveLength(1);
    expect(lines(render())).toEqual([
      'Kal: spent.',
      'Adhesion · la porte: ended',
      'Adhesion · on self: maintained',
    ]);
  });

  it('après « Décider plus tard », laisse la carte du socle seule', async () => {
    const { actor: author, combat, data } = request();
    const later = { request: { actor: author, combat, data } };
    messages.push(message({ content: '', whisper: [], flags: { [CES]: { later } } }));
    await onUpkeep(rule('done'));
    expect(messages).toHaveLength(1);
    // La carte d'un joueur ne compte pas.
    messages = [message({ content: '', whisper: [], flags: { [CES]: { later } } }, false)];
    await onUpkeep(rule('done'));
    expect(messages).toHaveLength(2);
  });

  it('dit la fin d’une infusion arrêtée', async () => {
    await onEnd(ending(infusions[0]!, ''));
    expect(messages[0]!.data.content).toContain('Kal’s infusion on la porte (Adhesion) has ended.');
    expect(messages[0]!.data.whisper).toEqual([]);
  });
});

// @vitest-environment jsdom
// La carte de la zone d'une infusion (#170) : le test opposé du sol glissant, à terre en auto ou par bouton, et le piège.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import type { RuleEvent } from '../src/ces';
import { drawZone, onZone } from '../src/features/infusions/zone';
import { cesDouble, type CesDouble } from './ces-double';

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

interface Posted {
  content: string;
  whisper: string[];
  flags: Record<string, Record<string, unknown>>;
}

let ces: CesDouble;
let user: { id: string; isGM: boolean };
let posted: Posted[];
let prone: boolean;
let own: ReturnType<typeof character>;
let author: ReturnType<typeof character>;
let token: { hidden: boolean };

function character(uuid: string, name: string, owner: string) {
  const flags: Record<string, unknown> = {};
  return {
    uuid,
    name,
    type: 'character',
    hasPlayerOwner: true,
    get isOwner() {
      return user.isGM || user.id === owner;
    },
    testUserPermission: ({ id }: { id: string }) => id === owner,
    getFlag: (_: string, key: string) => flags[key],
    setFlag: async (_: string, key: string, value: unknown) => void (flags[key] = value),
    total: 10,
    rollSkill: vi.fn(async function (this: { total: number }) {
      return { total: this.total };
    }),
  };
}

beforeEach(() => {
  ces = cesDouble();
  posted = [];
  prone = false;
  user = { id: 'me', isGM: false };
  token = { hidden: false };
  own = character('Actor.syl', 'Syl', 'me');
  author = character('Actor.kal', 'Kaladin', 'other');
  ces.api.infusions.get.mockReturnValue({ id: 'i1', author: author.uuid });
  ces.api.states.has.mockImplementation(() => prone);
  const documents = new Map<string, object>([
    [own.uuid, own],
    [author.uuid, author],
    ['Token.syl', token],
  ]);
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    settings: { settings: new Map() },
    modules: ces.modules,
    combats: [],
    users: [
      { id: 'me', isGM: false },
      { id: 'other', isGM: false },
      { id: 'gm', isGM: true },
    ],
  });
  vi.stubGlobal('CONFIG', {
    COSMERE: { skills: { agi: { label: 'Agility' }, abr: { label: 'Abrasion' } } },
  });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: Posted) => void posted.push(data),
  });
});

afterEach(() => vi.unstubAllGlobals());

const TEST = { skill: 'agi', versus: 'abr' };
const event = (
  { phase = 'due', mode = 'manual', test = true } = {},
  data: object = {},
): RuleEvent =>
  ({
    rule: 'infusion.zone',
    phase,
    mode,
    label: '',
    changes: [],
    undo: [],
    request: {
      rule: 'infusion.zone',
      actor: own.uuid,
      data: {
        infusion: 'i1',
        token: 'Token.syl',
        effect: 0,
        ...(test && { test: TEST }),
        ...data,
      },
    },
  }) as unknown as RuleEvent;

const message = (data: Posted) => ({
  id: `msg${posted.indexOf(data)}`,
  isContentVisible: true,
  getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
});

function render(index = 0): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = posted[index]!.content;
  drawZone(message(posted[index]!) as never, html);
  return html;
}

async function click(name: string, done: () => void) {
  render().querySelector<HTMLButtonElement>(`.cac-infusion-zone-${name}`)!.click();
  await vi.waitFor(done);
}

async function play(mine: number, theirs: number) {
  own.total = mine;
  author.total = theirs;
  await onZone(event());
  await click('test', () => expect(own.getFlag('', 'zonePlayed.msg0')).toBeDefined());
}

describe('le sol glissant', () => {
  it('une carte à chaque entrée, à qui possède le personnage et au MJ, qui nomme un auteur joueur', async () => {
    await onZone(event());
    await onZone(event());
    expect(posted).toHaveLength(2);
    expect(posted[0]!.whisper).toEqual(['me', 'gm']);
    expect(render().textContent).toContain('Kaladin');
    expect(render().querySelector('button')!.textContent).toContain('Agility');
  });

  it('auteur adversaire : son nom au MJ seul', async () => {
    author.type = 'adversary';
    await onZone(event());
    expect(posted[0]!.content).not.toContain('Kaladin');
    expect(render().textContent).not.toContain('Kaladin');
    user = { id: 'gm', isGM: true };
    expect(render().textContent).toContain('Kaladin');
  });

  it('auteur adversaire : son jet est aveugle, sans son nom, et son total tu aux joueurs', async () => {
    author.type = 'adversary';
    await play(9, 14);
    expect(author.rollSkill).toHaveBeenCalledWith(
      'abr',
      expect.objectContaining({ rollMode: 'blindroll', speaker: { alias: 'Slippery ground' } }),
    );
    expect(render().textContent).toContain('Agility 9');
    expect(render().textContent).not.toContain('14');
  });

  it('le jet de l’auteur est lancé sans fenêtre', async () => {
    await play(9, 14);
    expect(author.rollSkill).toHaveBeenCalledWith(
      'abr',
      expect.objectContaining({ configurable: false, rollMode: 'publicroll' }),
    );
  });

  it('en auto, plus bas : à terre par la règle du socle', async () => {
    ces.api.rules.mode.mockReturnValue('auto');
    await play(9, 14);
    await vi.waitFor(() => expect(ces.api.rules.run).toHaveBeenCalledWith(event().request));
    expect(ces.api.states.apply).not.toHaveBeenCalled();
    expect(render().textContent).toContain('falls Prone');
  });

  it('à égalité ou plus haut : reste debout', async () => {
    ces.api.rules.mode.mockReturnValue('auto');
    await play(12, 12);
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    expect(render().textContent).toContain('stays up');
    expect(render().querySelector('button')).toBeNull();
  });

  it('en manuel : un bouton met à terre, une seule fois', async () => {
    await play(9, 14);
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    await click('apply', () => expect(ces.api.rules.run).toHaveBeenCalled());
    await vi.waitFor(() => expect(render().querySelector('button')).toBeNull());
  });

  it('zone quittée depuis : le socle ne joue plus, l’état est posé quand même', async () => {
    ces.api.rules.run.mockResolvedValue(null);
    await play(9, 14);
    await click('apply', () =>
      expect(ces.api.states.apply).toHaveBeenCalledWith(own, 'prone', expect.anything()),
    );
  });

  it('fenêtre de jet fermée : rien', async () => {
    own.rollSkill.mockResolvedValueOnce(null as never);
    await onZone(event());
    await click('test', () => expect(own.rollSkill).toHaveBeenCalled());
    expect(author.rollSkill).not.toHaveBeenCalled();
    expect(own.getFlag('', 'zonePlayed.msg0')).toBeUndefined();
  });

  it('rien sur l’annonce `done` qui suit le test', async () => {
    await onZone(event({ phase: 'done', mode: 'auto' }));
    expect(posted).toHaveLength(0);
  });
});

describe('le piège', () => {
  it('en auto : une ligne à tous, sans l’auteur ni bouton', async () => {
    await onZone(event({ phase: 'done', mode: 'auto', test: false }));
    expect(posted[0]!.whisper).toEqual([]);
    expect(render().textContent).toBe('Syl is caught in a trap.');
  });

  it('personnage caché : au MJ seul', async () => {
    token.hidden = true;
    await onZone(event({ phase: 'done', mode: 'auto', test: false }));
    expect(posted[0]!.whisper).toEqual(['gm']);
  });

  it('en manuel : un bouton pose l’état, et l’annonce `done` ne redit rien', async () => {
    await onZone(event({ test: false }));
    await click('apply', () => expect(ces.api.rules.run).toHaveBeenCalled());
    await onZone(event({ phase: 'done', mode: 'manual', test: false }));
    expect(posted).toHaveLength(1);
  });
});

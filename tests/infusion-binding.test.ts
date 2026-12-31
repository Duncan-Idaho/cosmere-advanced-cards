// @vitest-environment jsdom
// *Binding Strike* et *Binding Shot* (#176) : qui a les boutons après une touche, ce qu'ils demandent au socle et ce
// que la carte fait payer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import {
  bindingsOf,
  drawBinding,
  HIT_FLAG,
  noteHit,
  readAnswer,
} from '../src/features/infusions/binding';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';
const ATTACK = 'Actor.hero.Item.strike';

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

let ces: CesDouble;
let user: { id: string; isGM: boolean };
let documents: Map<string, object>;
let posted: { content: string; whisper: string[] }[];
let dialog: ReturnType<typeof vi.fn>;
let canModify: boolean;

function actor(id: string, name: string, type: string, owners: string[]) {
  const flags: Record<string, unknown> = {};
  const self = {
    id,
    uuid: `Actor.${id}`,
    documentName: 'Actor',
    name,
    type,
    items: [] as object[],
    system: { resources: { inv: { value: 3, max: 5 }, foc: { value: 4 } } },
    get isOwner() {
      return user.isGM || owners.includes(user.id);
    },
    testUserPermission: ({ id: one }: { id: string }) => owners.includes(one),
    getFlag: (_: string, key: string) => flags[key],
    setFlag: vi.fn(async (_: string, key: string, value: unknown) => {
      flags[key] = value;
    }),
    update: vi.fn(async (changes: Record<string, number>) => {
      for (const [path, value] of Object.entries(changes)) {
        const [, , resource] = path.split('.');
        (self.system.resources as Record<string, { value: number }>)[resource!]!.value = value;
      }
    }),
  };
  return self;
}

let hero: ReturnType<typeof actor>;
let guard: ReturnType<typeof actor>;
let attack: { system: { id: string; attack: { type: string } }; actor: unknown; parent: unknown };
let talent: { type: string; name: string; system: { id: string } };

function card(flags: Record<string, unknown> = {}) {
  const own: Record<string, unknown> = { ...flags };
  return {
    id: 'msg1',
    isContentVisible: true,
    canUserModify: () => canModify,
    getFlag: (scope: string, key: string) =>
      scope === 'cosmere-rpg' ? ATTACK : (own[key] as never),
    setFlag: vi.fn(async (_: string, key: string, value: unknown) => {
      own[key] = value;
    }),
  };
}

beforeEach(() => {
  ces = cesDouble();
  posted = [];
  canModify = true;
  user = { id: 'me', isGM: false };
  hero = actor('hero', 'Kaladin', 'character', ['me']);
  guard = actor('guard', 'Garde', 'adversary', []);
  talent = { type: 'talent', name: 'Binding Strike', system: { id: 'binding-strike' } };
  hero.items.push(talent, {
    type: 'action',
    uuid: 'Actor.hero.Item.lashing',
    system: { id: 'ces-adhesion-full-lashing' },
  });
  attack = { system: { id: 'spear', attack: { type: 'melee' } }, actor: hero, parent: null };
  documents = new Map<string, object>([
    [ATTACK, attack],
    [hero.uuid, hero],
    [guard.uuid, guard],
  ]);
  ces.api.infusions.infuse.mockImplementation(async () => ({
    ok: true,
    change: { after: { location: null, carrier: { type: 'character', name: 'Garde' } } },
  }));
  ces.api.infusions.reinfuse.mockImplementation(async () => ({
    ok: true,
    change: { after: { location: null, carrier: { type: 'character', name: 'Garde' } } },
  }));
  dialog = vi.fn(async () => ({ points: 2, focus: false, extra: '' }));
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    modules: ces.modules,
    users: [
      { id: 'me', isGM: false },
      { id: 'gm', isGM: true },
    ],
  });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('foundry', { applications: { api: { DialogV2: { wait: dialog } } } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: { content: string; whisper: string[] }) => void posted.push(data),
  });
});

afterEach(() => vi.unstubAllGlobals());

const adhesion = (id = 'inf1', target = guard.uuid) => ({
  id,
  surge: 'adh',
  points: 2,
  location: null,
  target: 'character',
  carrier: { type: 'character', uuid: target, name: 'Garde' },
});

function render(message = card({ [HIT_FLAG]: [guard.uuid] }), reinfuse = true) {
  const html = document.createElement('li');
  html.innerHTML = '<div class="chat-card"><div class="chat-card-tray"></div></div>';
  drawBinding(message as never, html, reinfuse);
  return html;
}
const names = (html: HTMLElement) =>
  [...html.querySelectorAll('button')].map(({ className }) => className);
const click = async (html: HTMLElement, name: string) => {
  html.querySelector<HTMLButtonElement>(`.cac-binding-${name}`)!.click();
  await vi.waitFor(() => new Promise((resolve) => setTimeout(resolve)));
};

describe('quelle attaque ouvre le talent', () => {
  it('mêlée et Binding Strike, à distance et Binding Shot', () => {
    expect(bindingsOf(card() as never)).toMatchObject([{ talent: 'Binding Strike' }]);
    attack.system.attack.type = 'ranged';
    expect(bindingsOf(card() as never)).toEqual([]);
    talent.system.id = 'binding-shot';
    expect(bindingsOf(card() as never)).toHaveLength(1);
  });

  it('frappe d’une arme : le type est celui de l’arme', () => {
    attack.system.attack = undefined as never;
    attack.parent = { system: { attack: { type: 'melee' } } };
    expect(bindingsOf(card() as never)).toHaveLength(1);
  });

  it('sans le talent ou sans l’action qui infuse : rien', () => {
    hero.items.splice(1);
    expect(bindingsOf(card() as never)).toEqual([]);
    hero.items.splice(0);
    expect(bindingsOf(card() as never)).toEqual([]);
  });
});

describe('Rigged Weaponry (#169)', () => {
  const rigged = () =>
    hero.items.push(
      { type: 'talent', name: 'Rigged Weaponry', system: { id: 'rigged-weaponry' } },
      {
        type: 'action',
        uuid: 'Actor.hero.Item.rigid',
        system: { id: 'ces-tension-rigid-clothing' },
      },
    );

  it('en mêlée, à côté de Binding Strike ; à distance, rien', () => {
    rigged();
    expect(bindingsOf(card() as never).map(({ talent: name }) => name)).toEqual([
      'Binding Strike',
      'Rigged Weaponry',
    ]);
    attack.system.attack.type = 'ranged';
    expect(bindingsOf(card() as never)).toEqual([]);
  });

  it('infuse de Tension, ne propose jamais de réinfuser, et laisse Binding Strike sa place', async () => {
    rigged();
    ces.api.infusions.by.mockReturnValue([{ ...adhesion(), surge: 'tsn' }]);
    const message = card({ [HIT_FLAG]: [guard.uuid] });
    const html = render(message);
    expect(names(html)).toEqual(['cac-binding-infuse', 'cac-binding-infuse']);
    html.querySelectorAll('button')[1]!.click();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(ces.api.infusions.infuse).toHaveBeenCalledWith(
      hero,
      expect.objectContaining({ surge: 'tsn', origin: 'Actor.hero.Item.rigid' }),
    );
    expect(render(message).textContent).toContain('Binding Strike');
    expect(render(message).textContent).not.toContain('Rigged Weaponry');
  });
});

describe('touche notée', () => {
  it('une fois par cible, jamais l’auteur, seulement sur une carte qu’on peut écrire', async () => {
    const message = card();
    await Promise.all([
      noteHit(message as never, guard.uuid),
      noteHit(message as never, guard.uuid),
      noteHit(message as never, hero.uuid),
    ]);
    expect(message.getFlag(ID, HIT_FLAG)).toEqual([guard.uuid]);
    canModify = false;
    const other = card();
    await noteHit(other as never, guard.uuid);
    expect(other.setFlag).not.toHaveBeenCalled();
  });
});

describe('les boutons', () => {
  it('« Infuser » seul ; « Réinfuser » avec une Adhesion de l’auteur sur la cible, si le réglage le permet', () => {
    expect(names(render())).toEqual(['cac-binding-infuse']);
    ces.api.infusions.by.mockReturnValue([adhesion()]);
    expect(names(render())).toEqual(['cac-binding-infuse', 'cac-binding-reinfuse']);
    expect(names(render(undefined, false))).toEqual(['cac-binding-infuse']);
    ces.api.infusions.by.mockReturnValue([adhesion('inf1', 'Actor.other')]);
    expect(names(render())).toEqual(['cac-binding-infuse']);
  });

  it('rien sans touche, ni à qui ne possède pas l’auteur', () => {
    expect(names(render(card()))).toEqual([]);
    user = { id: 'other', isGM: false };
    expect(names(render())).toEqual([]);
  });

  it('infuser : pose sur la cible, l’investiture payée, une Opportunité déclarée', async () => {
    const message = card({ [HIT_FLAG]: [guard.uuid] });
    await click(render(message), 'infuse');
    expect(ces.api.infusions.infuse).toHaveBeenCalledWith(hero, {
      surge: 'adh',
      points: 2,
      into: guard.uuid,
      origin: 'Actor.hero.Item.lashing',
    });
    expect(hero.system.resources.inv.value).toBe(1);
    expect(hero.system.resources.foc.value).toBe(4);
    expect(posted[0]!.content).toContain('Kaladin infused Garde, points: 2.');
    expect(posted[0]!.whisper).toEqual([]);
    expect(names(render(message))).toEqual([]);
  });

  it('avec un texte : la pose reste sur la personne, pour que l’état agisse ; payé en focus', async () => {
    dialog.mockResolvedValue({ points: 1, focus: true, extra: 'sa botte' });
    await click(render(), 'infuse');
    expect(ces.api.infusions.infuse).toHaveBeenCalledWith(
      hero,
      expect.objectContaining({ into: guard.uuid }),
    );
    expect(posted[0]!.content).toContain('Garde (sa botte)');
    expect(hero.system.resources.foc.value).toBe(2);
  });

  it('réinfuser : le socle prend l’investiture, la carte seulement le focus', async () => {
    ces.api.infusions.by.mockReturnValue([adhesion()]);
    dialog.mockResolvedValue({ points: 2, focus: true, extra: '' });
    await click(render(), 'reinfuse');
    expect(ces.api.infusions.reinfuse).toHaveBeenCalledWith('inf1', 2);
    expect(hero.update).toHaveBeenCalledWith({ 'system.resources.foc.value': 2 });
  });

  it('plusieurs infusions : celle choisie', async () => {
    ces.api.infusions.by.mockReturnValue([adhesion('a'), adhesion('b')]);
    dialog.mockResolvedValue({ points: 1, focus: false, extra: 'b' });
    await click(render(), 'reinfuse');
    expect(ces.api.infusions.reinfuse).toHaveBeenCalledWith('b', 1);
  });

  it('pas assez d’investiture, fenêtre fermée ou refus du socle : rien de payé, les boutons restent', async () => {
    const message = card({ [HIT_FLAG]: [guard.uuid] });
    dialog
      .mockResolvedValueOnce({ points: 9, focus: false, extra: '' })
      .mockResolvedValueOnce(null);
    await click(render(message), 'infuse');
    await click(render(message), 'infuse');
    expect(ces.api.infusions.infuse).not.toHaveBeenCalled();
    ces.api.infusions.infuse.mockImplementation(async () => ({ ok: false, refused: 'noGM' }));
    await click(render(message), 'infuse');
    expect(hero.update).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
    expect(names(render(message))).toEqual(['cac-binding-infuse']);
  });

  it('adversaire : boutons et compte rendu au MJ seul', async () => {
    hero.type = 'adversary';
    hero.testUserPermission = () => false;
    user = { id: 'gm', isGM: true };
    await click(render(), 'infuse');
    expect(posted[0]!.whisper).toEqual(['gm']);
  });
});

describe('la fenêtre', () => {
  it('lit les points, le coût et le texte', () => {
    const form = document.createElement('form');
    form.innerHTML =
      '<input name="points" value="2"><input type="radio" name="cost" value="focus" checked>' +
      '<input name="extra" value=" sa botte ">';
    expect(readAnswer(form)).toEqual({ points: 2, focus: true, extra: 'sa botte' });
  });
});

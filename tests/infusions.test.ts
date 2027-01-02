// @vitest-environment jsdom
// La carte d'une infusion (#166) : qui voit quoi, ce que ses boutons demandent au socle, et la fenêtre du choix.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import type { InfusionChange, RuleEvent } from '../src/ces';
import { follow, readEntry } from '../src/features/infusions/ask';
import { acceptAlone, drawCard, onInfusionChange, onPlace } from '../src/features/infusions/card';
import { choiceOf, entryOf, peopleFor, type InfusedActor } from '../src/features/infusions/places';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';
const ACTION = 'Actor.hero.Item.bind';

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

interface Card {
  phase: string;
  choice: string;
}
type Flags = Record<string, Record<string, unknown>>;
interface Data {
  content?: string;
  whisper?: string[];
  flags: Flags;
}

let ces: CesDouble;
let user: { id: string; isGM: boolean };
let users: { id: string; isGM: boolean }[] & { activeGM?: object | null };
let messages: ReturnType<typeof message>[] = [];
let documents: Map<string, object>;
let rule: { infuses: { surge: string; into: string[] } };
let action: {
  documentName: string;
  uuid: string;
  name: string;
  system: { activation: { type: string } };
};
let dialog: ReturnType<typeof vi.fn>;
let modifiable: boolean;

let count = 0;

function message(data: Data) {
  return {
    id: `msg${count++}`,
    data,
    author: { id: 'me' },
    isContentVisible: true,
    canUserModify: () => modifiable,
    getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
    update: vi.fn(async ({ flags, ...rest }: Partial<Data>) => {
      Object.assign(data, rest);
      if (!flags) return;
      const own = (data.flags[ID] ??= {});
      own.infusion = { ...(own.infusion as object), ...(flags[ID]!.infusion as object) };
    }),
  };
}

/** Le joueur « me » possède le héros et son allié ; le garde est au MJ. */
const actor = (id: string, name: string, type: string, owners: string[], items: object[] = []) => ({
  documentName: 'Actor',
  uuid: `Actor.${id}`,
  name,
  type,
  items,
  system: { resources: { inv: { value: 2, max: { value: 5 } } } },
  get isOwner() {
    return user.isGM || owners.includes(user.id);
  },
  testUserPermission: ({ id: one }: { id: string }) => one === 'gm' || owners.includes(one),
});

let hero: ReturnType<typeof actor>;
let guard: ReturnType<typeof actor>;
let ally: ReturnType<typeof actor>;
const as = (one: object) => one as unknown as InfusedActor;

beforeEach(() => {
  ces = cesDouble();
  messages = [];
  modifiable = true;
  user = { id: 'me', isGM: false };
  users = Object.assign(
    [
      { id: 'gm', isGM: true },
      { id: 'me', isGM: false },
      { id: 'friend', isGM: false },
    ],
    { activeGM: { isSelf: false } },
  );
  hero = actor('hero', 'Kal <b>', 'character', ['me']);
  ally = actor('ally', 'Teft', 'character', ['friend']);
  guard = actor('guard', 'Garde', 'adversary', []);
  const item = (
    owner: { uuid: string; items: object[] },
    id: string,
    name: string,
    type: string,
  ) => {
    const made = {
      documentName: 'Item',
      uuid: `${owner.uuid}.Item.${id}`,
      name,
      type,
      actor: owner,
    };
    owner.items.push(made);
    return made;
  };
  action = {
    documentName: 'Item',
    uuid: ACTION,
    name: 'Lier',
    system: { activation: { type: 'utility' } },
  };
  documents = new Map<string, object>(
    [
      hero,
      ally,
      guard,
      action,
      item(guard, 'boot', 'Botte ferrée', 'equipment'),
      item(guard, 'skill', 'Ruse', 'talent'),
      item(hero, 'spear', 'Lance', 'weapon'),
    ].map((one) => [one.uuid, one]),
  );
  rule = { infuses: { surge: 'adh', into: ['character', 'item', 'location'] } };
  ces.api.catalog.find.mockImplementation(() => rule);
  ces.api.infusions.pending.mockReturnValue({ req: { points: 3, item: ACTION } });
  dialog = vi.fn(async () => null);
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    modules: ces.modules,
    settings: { get: () => true },
    users,
    combats: [],
    messages: {
      get contents() {
        return messages;
      },
    },
  });
  vi.stubGlobal('canvas', { tokens: { placeables: [{ actor: hero }, { actor: ally }] } });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('foundry', { applications: { api: { DialogV2: { wait: dialog } } } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: Data) => void messages.push(message(data)),
  });
  // La carte de l'usage, écrite par le système.
  messages.push(
    message({
      content: '<div class="chat-card"><div class="chat-card-tray"></div></div>',
      flags: { 'cosmere-rpg': { 'message.item': ACTION } },
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

const event = (phase: 'due' | 'done', data: object = {}) =>
  ({
    rule: 'infusion.place',
    phase,
    request: {
      rule: 'infusion.place',
      actor: 'Actor.hero',
      data: {
        request: 'req',
        item: ACTION,
        points: 3,
        more: [],
        targets: ['Actor.guard'],
        ...data,
      },
    },
  }) as unknown as RuleEvent;

const cardIn = (index: number) => messages[index]!.data.flags[ID]!.infusion as Card;

function render(index = 0): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = messages[index]!.data.content!;
  drawCard(messages[index] as never, html);
  return html;
}
const buttons = (html: HTMLElement) =>
  [...html.querySelectorAll('button')].map(({ className }) =>
    className.replace('cac-infusion-', ''),
  );
/** Les boutons que la carte met côte à côte. */
const pair = (html: HTMLElement) => {
  const row = html.querySelector<HTMLElement>('.cac-infusion-pair');
  return row && buttons(row);
};
const click = async (html: HTMLElement, name: string) => {
  html.querySelector<HTMLButtonElement>(`.cac-infusion-${name}`)!.click();
  await vi.waitFor(() => new Promise((resolve) => setTimeout(resolve)));
};
const asGM = () => {
  user = { id: 'gm', isGM: true };
  users.activeGM = { isSelf: true };
};
const boot = { person: 'Actor.guard', place: 'named', name: ' Botte ' };
const BOOT = { create: { name: 'Botte', on: 'Actor.guard' } };

describe('demande en attente', () => {
  it('se pose sur la carte de l’action, sans autre carte ; boutons à l’auteur et au MJ seuls', async () => {
    await onPlace(event('due', { into: 'Actor.guard', test: true }));
    expect(messages).toHaveLength(1);
    // Le socle ne laisse refuser qu'à qui possède la cible.
    expect(buttons(render())).toEqual(['infuse']);
    expect(render().querySelector('.cac-infusion')!.nextElementSibling!.className).toBe(
      'chat-card-tray',
    );
    asGM();
    expect(buttons(render())).toEqual(['infuse', 'refuse']);
    expect(pair(render())).toEqual(['infuse', 'refuse']);
    user = { id: 'friend', isGM: false };
    expect(render().querySelector('.cac-infusion')).toBeNull();
  });

  it('fenêtre fermée : rien n’est demandé, les boutons restent', async () => {
    await onPlace(event('due', { into: 'Actor.guard', test: true }));
    const html = render();
    await click(html, 'infuse');
    expect(dialog).toHaveBeenCalledOnce();
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    expect(cardIn(0).choice).toBeUndefined();
    expect(html.querySelector<HTMLButtonElement>('.cac-infusion-infuse')!.disabled).toBe(false);
  });

  it('objet d’un autre : l’accord est demandé au MJ, qui confirme le même objet', async () => {
    await onPlace(event('due', { into: 'Actor.guard', test: true }));
    dialog.mockResolvedValue(boot);
    await click(render(), 'infuse');
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    expect(messages).toHaveLength(2);
    expect(messages[1]!.data.whisper).toEqual(['gm']);
    expect(buttons(render(0))).toEqual(['change']);
    expect(render(1).textContent).toContain('Kal <b> wants to infuse: Botte (Garde), points: 3.');

    asGM();
    expect(buttons(render(1))).toEqual(['confirm', 'refuse', 'choose']);
    // « Choisir un objet… » garde sa ligne.
    expect(pair(render(1))).toEqual(['confirm', 'refuse']);
    await click(render(1), 'confirm');
    expect(ces.api.rules.run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: expect.objectContaining({ request: 'req', into: BOOT }) }),
    );
  });

  it('personnage d’un autre joueur : son propriétaire est prévenu aussi, et peut refuser', async () => {
    await onPlace(event('due', { into: 'Actor.ally', targets: ['Actor.ally'], test: true }));
    dialog.mockResolvedValue({ person: 'Actor.ally', place: 'itself', name: '' });
    await click(render(), 'infuse');
    expect(messages[1]!.data.whisper).toEqual(['gm', 'friend']);
    user = { id: 'friend', isGM: false };
    await click(render(1), 'refuse');
    expect(ces.api.infusions.refuse).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: expect.objectContaining({ into: 'Actor.ally' }) }),
    );
  });

  it('changer d’avis réutilise la carte de l’accord, et remplace tout le choix', async () => {
    await onPlace(event('due', { into: 'Actor.guard', test: true }));
    dialog.mockResolvedValue(boot);
    await click(render(), 'infuse');
    dialog.mockResolvedValue({ person: 'Actor.ally', place: 'named', name: 'Cape' });
    await click(render(), 'change');
    expect(messages).toHaveLength(2);
    expect(messages[1]!.data.whisper).toEqual(['gm', 'friend']);
    expect(JSON.parse(cardIn(1).choice)).toEqual({
      into: { create: { name: 'Cape', on: 'Actor.ally' } },
      more: [],
    });
  });

  it('son propre objet ou un lieu : posé sans demander', async () => {
    await onPlace(event('due', { targets: [] }));
    dialog.mockResolvedValue({ person: 'location', place: '', name: 'La porte' });
    await click(render(), 'infuse');
    expect(ces.api.rules.run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        data: expect.objectContaining({ into: { location: 'La porte' } }),
      }),
    );
    expect(messages).toHaveLength(1);
  });

  it('une seule possibilité, sans test : l’accord part sans fenêtre ni clic', async () => {
    rule.infuses.into = ['self', 'character'];
    await onPlace(event('due', { into: 'Actor.guard' }));
    expect(messages).toHaveLength(2);
    expect(buttons(render(0))).toEqual([]);
    asGM();
    expect(buttons(render(1))).toEqual(['confirm', 'refuse']);
  });

  it('demande déjà réglée : plus de bouton', async () => {
    await onPlace(event('due', { into: 'Actor.guard', test: true }));
    ces.api.infusions.pending.mockReturnValue({});
    expect(buttons(render())).toEqual([]);
    expect(render().textContent).toContain('already been settled');
  });

  it('auteur adversaire : rien pour les joueurs', async () => {
    hero.type = 'adversary';
    await onPlace(event('due', { into: 'Actor.ally', test: true }));
    user = { id: 'friend', isGM: false };
    expect(render().querySelector('.cac-infusion')).toBeNull();
  });
});

describe('règle en auto', () => {
  const chosen = async () => {
    ces.api.rules.mode.mockReturnValue('auto');
    await onPlace(event('due', { targets: ['Actor.guard'] }));
    dialog.mockResolvedValue(boot);
    await click(render(), 'infuse');
  };

  it('le choix du joueur est posé par le MJ actif, sans carte d’accord', async () => {
    await chosen();
    expect(messages).toHaveLength(1);
    await acceptAlone(messages[0] as never);
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    asGM();
    await acceptAlone(messages[0] as never);
    expect(ces.api.rules.run).toHaveBeenCalledOnce();
  });

  it.each([
    ['écrit par qui ne possède pas l’auteur', () => (messages[0]!.author = { id: 'friend' })],
    ['que l’action ne permet pas', () => (rule.infuses.into = ['character'])],
    ['d’une action à test', () => (action.system.activation.type = 'skill_test')],
  ])('un choix %s attend un clic', async (_, change) => {
    await chosen();
    change();
    asGM();
    await acceptAlone(messages[0] as never);
    expect(ces.api.rules.run).not.toHaveBeenCalled();
  });
});

const infusion = (more: object = {}) => ({
  id: 'inf',
  author: 'Actor.hero',
  target: 'item',
  points: 3,
  carrier: { type: 'item', uuid: 'Actor.guard.Item.boot', name: 'Botte ferrée' },
  ...more,
});
const placed = async (found = infusion()) => {
  ces.api.infusions.get.mockReturnValue(found);
  await onInfusionChange({
    change: 'infused',
    after: found,
    delta: 3,
    user: 'gm',
    reason: { rule: 'infusion.place', item: ACTION },
  } as unknown as InfusionChange);
  await onPlace(event('done', { into: found.carrier.uuid }));
};

describe('infusion posée', () => {
  it('la carte le dit à tous ; annulation à l’auteur, tant que rien n’est dépensé', async () => {
    await placed();
    expect(messages).toHaveLength(1);
    expect(render().textContent).toContain('Kal <b> infused Botte ferrée (Garde), points: 3.');
    await click(render(), 'undo');
    expect(ces.api.infusions.recover).toHaveBeenCalledExactlyOnceWith('inf');

    ces.api.infusions.get.mockReturnValue(infusion({ points: 2 }));
    expect(render().querySelector<HTMLButtonElement>('.cac-infusion-undo')!.disabled).toBe(true);
    user = { id: 'friend', isGM: false };
    expect(buttons(render())).toEqual([]);
    expect(render().textContent).toContain('infused');
  });

  it('la carte de l’accord le dit aussi, sans répéter les boutons', async () => {
    await onPlace(event('due', { into: 'Actor.guard', test: true }));
    dialog.mockResolvedValue(boot);
    await click(render(), 'infuse');
    asGM();
    await placed();
    expect(buttons(render(0))).toEqual(['undo', 'move']);
    expect(render(1).textContent).toContain('infused');
    expect(buttons(render(1))).toEqual([]);
  });

  it('auteur sans place pour les points : pas d’annulation', async () => {
    await placed();
    hero.system.resources.inv.value = 3;
    expect(render().querySelector<HTMLButtonElement>('.cac-infusion-undo')!.disabled).toBe(true);
  });

  it('le MJ change l’objet', async () => {
    await placed();
    asGM();
    dialog.mockResolvedValue(boot);
    await click(render(), 'move');
    expect(ces.api.infusions.move).toHaveBeenCalledExactlyOnceWith('inf', BOOT);
  });

  it('sur soi : ni annulation ni déplacement ; finie, la carte le dit', async () => {
    asGM();
    await placed(
      infusion({
        points: null,
        target: 'self',
        carrier: { type: 'actor', uuid: 'Actor.hero', name: 'Kal' },
      }) as never,
    );
    expect(buttons(render())).toEqual([]);
    ces.api.infusions.get.mockReturnValue(null);
    expect(render().textContent).toContain('is over');
  });

  it('auteur adversaire : les joueurs voient l’effet, ni l’auteur ni les points', async () => {
    asGM();
    hero.type = 'adversary';
    await placed(
      infusion({
        target: 'character',
        carrier: { type: 'actor', uuid: 'Actor.ally', name: 'Teft' },
      }) as never,
    );
    expect(messages).toHaveLength(2);
    expect(messages[1]!.data.whisper).toEqual([]);
    expect(render(1).textContent).toBe('Teft is under the effect of Lier.');
    expect(JSON.stringify(messages[1]!.data.flags)).not.toContain('hero');
  });

  it('auteur adversaire, sur un garde ou un lieu : pas de carte pour les joueurs', async () => {
    asGM();
    hero.type = 'adversary';
    await placed();
    expect(messages).toHaveLength(1);
  });
});

it('pose refusée : ses cartes le disent, par le MJ actif', async () => {
  await onPlace(event('due', { request: 'refused', into: 'Actor.guard', test: true }));
  expect(cardIn(0).phase).toBe('due');
  ces.api.infusions.pending.mockReturnValue({});
  const refused = {
    change: 'refused',
    after: null,
    delta: -3,
    user: 'gm',
    reason: { rule: 'infusion.place', item: ACTION },
  } as unknown as InfusionChange;
  await onInfusionChange(refused);
  expect(cardIn(0).phase).toBe('due');
  asGM();
  await onInfusionChange(refused);
  expect(cardIn(0).phase).toBe('refused');
  expect(render().textContent).toContain('given back');
});

describe('fenêtre', () => {
  const search = () => ({
    author: as(hero),
    rule: { into: ['self', 'character', 'item', 'location'] as never[] },
    targets: ['Actor.guard'],
  });

  it('la cible d’abord ; l’inventaire d’un autre ne se montre pas', () => {
    const people = peopleFor(search());
    expect(people.map(({ name }) => name)).toEqual(['Garde', 'Kal <b>', 'A place']);
    expect(people[0]!.places.map(({ value }) => value)).toEqual(['itself', 'named']);
    expect(people[1]!.places.map(({ label }) => label)).toEqual([
      'The person',
      'Lance',
      'An object to name',
    ]);
    asGM();
    // Ni talent ni action.
    expect(peopleFor(search())[0]!.places.map(({ label }) => label)).toContain('Botte ferrée');
    expect(peopleFor(search())[0]!.places.map(({ label }) => label)).not.toContain('Ruse');
  });

  it('le propriétaire de la cible ne choisit que chez lui', () => {
    user = { id: 'friend', isGM: false };
    expect(peopleFor(search()).map(({ name }) => name)).toEqual(['Teft']);
  });

  it('reprend le texte proposé, et refuse un nom vide', () => {
    asGM();
    const people = peopleFor(search());
    expect(entryOf(BOOT, as(hero), people)).toEqual({ ...boot, name: 'Botte' });
    expect(choiceOf({ ...boot, name: ' ' }, as(hero), [])).toBeNull();
    expect(choiceOf(boot, as(hero), [])).toEqual({ into: BOOT, more: [] });
  });

  it('les autres cibles suivent la personne choisie, pas un objet', () => {
    const targets = ['Actor.guard', 'Actor.ally', 'Actor.hero'];
    const itself = { person: 'Actor.ally', place: 'itself', name: '' };
    expect(choiceOf(itself, as(hero), targets)).toEqual({
      into: 'Actor.ally',
      more: ['Actor.guard'],
    });
    expect(choiceOf({ ...itself, person: 'Actor.hero' }, as(hero), targets)!.into).toBe('self');
  });

  it('les objets suivent la personne ; le nom ne se montre que s’il sert', () => {
    const people = peopleFor(search());
    const form = document.createElement('div');
    form.innerHTML = `<div><select name="person">${people
      .map(({ uuid }) => `<option value="${uuid}"></option>`)
      .join(
        '',
      )}</select></div><div class="cac-infuse-place"><select name="place"><option value="itself"></option></select></div>
      <div class="cac-infuse-name"><input name="name"></div>`;
    follow(form, people);
    const name = form.querySelector<HTMLElement>('.cac-infuse-name')!;
    expect(name.hidden).toBe(true);
    const person = form.querySelector<HTMLSelectElement>('[name="person"]')!;
    person.value = 'location';
    person.dispatchEvent(new Event('change'));
    expect(name.hidden).toBe(false);
    expect(form.querySelector<HTMLElement>('.cac-infuse-place')!.hidden).toBe(true);
    person.value = 'Actor.hero';
    person.dispatchEvent(new Event('change'));
    expect(readEntry(form).place).toBe('itself');
    expect(name.hidden).toBe(true);
  });
});

describe('« Préciser » (#169)', () => {
  const placed = (surge: string, target: string) => {
    messages[0]!.data.flags[ID] = {
      infusion: { ...event('done'), id: 'inf1', points: 3, target: 'Garde' },
    };
    ces.api.infusions.get.mockReturnValue({
      id: 'inf1',
      surge,
      target,
      points: 3,
      carrier: { type: 'character', uuid: guard.uuid, name: 'Garde' },
    });
  };

  it('le texte se dit sur la carte, et ne touche pas à l’infusion', async () => {
    placed('adh', 'character');
    dialog.mockResolvedValue({ detail: 'sa botte, au sol' });
    render().querySelector<HTMLButtonElement>('.cac-infusion-detail')!.click();
    await vi.waitFor(() => expect(render().textContent).toContain('Garde (sa botte, au sol)'));
    dialog.mockResolvedValue({ detail: '' });
    render().querySelector<HTMLButtonElement>('.cac-infusion-detail')!.click();
    await vi.waitFor(() => expect(render().textContent).not.toContain('sa botte'));
    expect(ces.api.infusions.move).not.toHaveBeenCalled();
  });

  it('seulement pour ce qui colle ou raidit une personne, sur une carte qu’on peut écrire', () => {
    placed('grv', 'character');
    expect(buttons(render())).not.toContain('detail');
    placed('adh', 'item');
    expect(buttons(render())).not.toContain('detail');
    placed('tsn', 'character');
    expect(buttons(render())).toContain('detail');
    modifiable = false;
    expect(buttons(render())).not.toContain('detail');
  });
});

describe('un jeton à créer (#171)', () => {
  const spot = (name: string) => ({
    token: { scene: 's', x: 0, y: 0, size: 5, name, img: 'bear.webp' },
  });
  const refused = {
    change: 'refused',
    reason: { rule: 'infusion.place', item: ACTION },
    user: 'me',
  };

  beforeEach(() => {
    rule = { infuses: { surge: 'ill', into: ['character'], token: {} } } as never;
    Object.assign(action, { actor: hero });
  });

  it('en manuel : la carte nomme les jetons, sans autre choix, et pose la demande telle quelle', async () => {
    const asked = event('due', { into: spot('Ours'), more: [spot('Ours')] });
    await onPlace(asked);
    const html = render();
    expect(html.textContent).toContain('Ours × 2');
    expect(buttons(html)).toEqual(['confirm', 'refuse']);
    html.querySelector<HTMLButtonElement>('.cac-infusion-confirm')!.click();
    await vi.waitFor(() => expect(ces.api.rules.run).toHaveBeenCalledWith(asked.request));
    expect(dialog).not.toHaveBeenCalled();
  });

  it('placement abandonné : la carte de l’action dit que tout est rendu', async () => {
    await onInfusionChange(refused as unknown as InfusionChange);
    expect(cardIn(0).phase).toBe('cancelled');
    expect(render().textContent).toContain('Nothing was created');
  });

  it('le refus d’une demande en attente n’est pas un abandon', async () => {
    await onPlace(event('due', { into: spot('Ours') }));
    messages.push(message({ content: '', flags: { 'cosmere-rpg': { 'message.item': ACTION } } }));
    ces.api.infusions.pending.mockReturnValue({});
    await onInfusionChange(refused as unknown as InfusionChange);
    expect(messages.at(-1)!.data.flags[ID]).toBeUndefined();
  });
});

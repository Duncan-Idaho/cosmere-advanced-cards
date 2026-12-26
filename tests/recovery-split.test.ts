// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as recoverySplit from '../src/features/recovery-split';
import { adjustSplit, defaultSplit, rooms } from '../src/features/recovery-split/split';

const ID = 'cosmere-advanced-cards';
const KEY = `${ID}.recoverySplit`;

describe('répartition', () => {
  it.each([
    // total, manque santé, manque focus → santé, focus
    [6, 10, 10, 6, 0],
    [6, 4, 10, 4, 2],
    [6, 0, 3, 0, 3],
    [6, 2, 1, 2, 1],
    [6, 0, 0, 0, 0],
    [0, 5, 5, 0, 0],
  ])('par défaut, %i points pour %i santé et %i focus manquants', (total, hea, foc, h, f) => {
    expect(defaultSplit(total, { hea, foc })).toEqual({ hea: h, foc: f });
  });

  it.each([
    // côté saisi, valeur → santé, focus (6 points, 5 santé et 4 focus manquants)
    ['hea', 2, 2, 4],
    ['hea', 9, 5, 1],
    ['hea', -3, 0, 4],
    ['hea', Number.NaN, 0, 4],
    ['hea', 2.7, 2, 4],
    ['foc', 1, 5, 1],
    ['foc', 9, 2, 4],
  ] as const)('saisie de %s = %s : santé %i, focus %i', (side, value, hea, foc) => {
    expect(adjustSplit(6, { hea: 5, foc: 4 }, side, value)).toEqual({ hea, foc });
  });

  it('ne compte aucune place au-delà du maximum', () => {
    expect(rooms(actor({ hea: [12, 12], foc: [5, 4] }) as never)).toEqual({ hea: 0, foc: 0 });
    expect(rooms(actor({ hea: [3, 12], foc: [1, 4] }) as never)).toEqual({ hea: 9, foc: 3 });
  });
});

interface Resources {
  hea: [number, number];
  foc: [number, number];
}

function actor(
  { hea, foc }: Resources = { hea: [4, 12], foc: [1, 4] },
  { owner = true, uuid = 'Actor.a' } = {},
) {
  const resource = ([value, max]: [number, number]) => ({ value, max: { value: max } });
  const self = {
    uuid,
    name: 'Perso',
    isOwner: owner,
    system: { resources: { hea: resource(hea), foc: resource(foc) } },
    update: vi.fn(async (data: Record<string, number>) => {
      for (const key of ['hea', 'foc'] as const) {
        const value = data[`system.resources.${key}.value`];
        if (value !== undefined) self.system.resources[key].value = value;
      }
    }),
  };
  return self;
}

type Hook = (...args: unknown[]) => void;

let settings: Map<string, Record<string, unknown>>;
let values: Map<string, unknown>;
let hooks: Map<string, Hook>;
let documents: Map<string, unknown>;
let user: { isGM: boolean };
let warn: ReturnType<typeof vi.fn>;

beforeEach(() => {
  settings = new Map();
  values = new Map();
  hooks = new Map();
  documents = new Map();
  user = { isGM: false };
  warn = vi.fn();
  vi.stubGlobal('game', {
    user,
    settings: {
      register: (namespace: string, key: string, data: Record<string, unknown>) =>
        settings.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(`${namespace}.${key}`) ?? settings.get(`${namespace}.${key}`)!.default,
    },
    i18n: {
      localize: (key: string) => key,
      format: (key: string, data: object) => `${key} ${JSON.stringify(data)}`,
    },
  });
  vi.stubGlobal('Hooks', { on: (name: string, callback: Hook) => hooks.set(name, callback) });
  vi.stubGlobal('ui', { notifications: { warn } });
  // Comme Foundry : un document imbriqué dans un paquet lève, sauf `strict: false`.
  vi.stubGlobal('fromUuidSync', (uuid: string, options?: { strict: boolean }) => {
    if (/^Compendium\..*\.Item\.\w+\.Item\./.test(uuid) && options?.strict !== false) {
      throw new Error('cannot be retrieved synchronously');
    }
    return documents.get(uuid) ?? null;
  });
  recoverySplit.register();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

interface MessageOptions {
  author?: boolean;
  visible?: boolean;
}

function message({
  item,
  rolls = [],
  author = true,
  visible = true,
}: MessageOptions & { item?: string; rolls?: object[] } = {}) {
  const flags = new Map<string, unknown>();
  return {
    isAuthor: author,
    isContentVisible: visible,
    rolls,
    damageRolls: item ? rolls : [],
    getFlag: (scope: string, key: string) =>
      scope === 'cosmere-rpg' && key === 'message.item' ? item : flags.get(`${scope}.${key}`),
    setFlag: vi.fn(async (scope: string, key: string, value: unknown) => {
      flags.set(`${scope}.${key}`, value);
    }),
  };
}

/** Carte de l'action *Recover* : un jet de soin et ses boutons d'application du système. */
function recoverMessage(who: ReturnType<typeof actor>, total = 6, options: MessageOptions = {}) {
  documents.set('Actor.a.Item.r', { system: { id: 'recover' }, actor: who });
  return message({ item: 'Actor.a.Item.r', rolls: [{ total, options: {} }], ...options });
}

/** Message du jet de repos court, marqué par le hook du système. */
function restMessage(who: ReturnType<typeof actor>, total = 6, options: MessageOptions = {}) {
  documents.set(who.uuid, who);
  const roll = { total, options: {} };
  hooks.get('cosmere-rpg.shortRestRecoveryRoll')!(roll, who);
  return message({ rolls: [roll], ...options });
}

function card(): HTMLElement {
  const element = document.createElement('li');
  element.innerHTML = `<div class="message-content"><div class="chat-card">
    <section class="chat-card-section damage"><div class="apply-buttons"><button>soin</button></div></section>
  </div></div>`;
  document.body.append(element);
  return element;
}

type Message = ReturnType<typeof message>;

function render(msg: Message): HTMLElement {
  const html = card();
  recoverySplit.onRenderCard(msg as never, html);
  return html;
}

const input = (html: HTMLElement, side: 'hea' | 'foc') =>
  html.querySelector<HTMLInputElement>(`.cac-recovery input[name="${side}"]`)!;
const button = (html: HTMLElement) =>
  html.querySelector<HTMLButtonElement>('.cac-recovery button')!;

function type(html: HTMLElement, side: 'hea' | 'foc', value: string) {
  const field = input(html, side);
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

const split = (html: HTMLElement) => [input(html, 'hea').value, input(html, 'foc').value];

describe('réglage', () => {
  it('est au registre des fonctions', () => {
    expect(features.recoverySplit).toBe(recoverySplit);
  });

  it('est un réglage du monde, activé par défaut', () => {
    expect(settings.get(KEY)).toMatchObject({
      scope: 'world',
      config: true,
      type: Boolean,
      default: true,
    });
    expect(recoverySplit.isActive()).toBe(true);
    values.set(KEY, false);
    expect(recoverySplit.isActive()).toBe(false);
  });

  it('a ses textes en anglais et en français', () => {
    const keys = ['name', 'hint'].map((key) => `${ID}.settings.recoverySplit.${key}`);
    for (const key of ['title', 'health', 'focus', 'apply', 'applied', 'denied']) {
      keys.push(`${ID}.recoverySplit.${key}`);
    }
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of keys) expect(lang[key], key).toBeTruthy();
    }
    expect(Object.keys(fr)).toEqual(Object.keys(en));
  });
});

describe.each([
  ['Recover', recoverMessage],
  ['repos court', restMessage],
])('carte de %s', (_name, make) => {
  it('propose la répartition par défaut, bornée par les maximums', () => {
    const html = render(make(actor({ hea: [8, 12], foc: [1, 4] })));
    expect(split(html)).toEqual(['4', '2']);
  });

  it('ajuste un côté quand l’autre change', () => {
    const html = render(make(actor({ hea: [4, 12], foc: [1, 4] })));
    expect(split(html)).toEqual(['6', '0']);
    type(html, 'hea', '4');
    expect(split(html)).toEqual(['4', '2']);
    type(html, 'foc', '8');
    expect(split(html)).toEqual(['3', '3']);
  });

  it('applique la répartition à l’acteur, une seule fois', async () => {
    const who = actor({ hea: [4, 12], foc: [1, 4] });
    const msg = make(who);
    const html = render(msg);
    type(html, 'hea', '4');
    button(html).click();
    button(html).click();
    await vi.waitFor(() => expect(msg.setFlag).toHaveBeenCalled());

    expect(who.update).toHaveBeenCalledExactlyOnceWith({
      'system.resources.hea.value': 8,
      'system.resources.foc.value': 3,
    });
    expect(msg.setFlag).toHaveBeenCalledExactlyOnceWith(ID, 'recovery', { hea: 4, foc: 2 });

    const again = render(msg);
    expect(again.querySelector('.cac-recovery input, .cac-recovery button')).toBeNull();
    expect(again.querySelector('.cac-recovery')!.textContent).toContain('"hea":"4","foc":"2"');
  });

  it('borne à l’application par les valeurs du moment', async () => {
    const who = actor({ hea: [4, 12], foc: [1, 4] });
    const msg = make(who);
    const html = render(msg);
    who.system.resources.hea.value = 11;
    button(html).click();
    await vi.waitFor(() => expect(msg.setFlag).toHaveBeenCalled());

    expect(who.system.resources.hea.value).toBe(12);
    expect(msg.setFlag).toHaveBeenCalledExactlyOnceWith(ID, 'recovery', { hea: 1, foc: 0 });
  });

  it('suit les changements de l’acteur', () => {
    const who = actor({ hea: [12, 12], foc: [4, 4] });
    const html = render(make(who));
    expect(split(html)).toEqual(['0', '0']);
    expect(button(html).disabled).toBe(true);

    who.system.resources.hea.value = 10;
    hooks.get('updateActor')!(who);

    expect(split(html)).toEqual(['2', '0']);
    expect(button(html).disabled).toBe(false);
  });

  // Foundry V14 : détacher le journal déplace ses éléments dans le `document` d'une autre fenêtre.
  it('suit l’acteur depuis une fenêtre détachée', () => {
    const who = actor({ hea: [12, 12], foc: [4, 4] });
    const html = render(make(who));
    const detached = document.implementation.createHTMLDocument();
    detached.body.append(detached.adoptNode(html));

    who.system.resources.hea.value = 10;
    hooks.get('updateActor')!(who);

    expect(split(html)).toEqual(['2', '0']);
  });

  it('prévient et permet de réessayer si l’application échoue', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const who = actor();
    who.update.mockRejectedValueOnce(new Error('refus'));
    const msg = make(who);
    const html = render(msg);
    button(html).click();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());

    expect(msg.setFlag).not.toHaveBeenCalled();
    expect(button(html).disabled).toBe(false);
    vi.restoreAllMocks();
  });

  it.each([
    ['d’un acteur qu’on ne possède pas', { owner: false }, {}],
    ['du message d’un autre, sans être MJ', {}, { author: false }],
    ['au contenu caché', {}, { visible: false }],
  ])('n’a pas de fenêtre %s', (_why, owner, options) => {
    const html = render(make(actor(undefined, owner), 6, options));
    expect(html.querySelector('.cac-recovery')).toBeNull();
  });

  it('a sa fenêtre chez le MJ sur le jet d’un autre', () => {
    user.isGM = true;
    const html = render(make(actor(), 6, { author: false }));
    expect(button(html)).not.toBeNull();
  });
});

describe('objet imbriqué dans un paquet', () => {
  it('laisse la carte telle quelle, sans erreur', () => {
    const msg = message({
      item: 'Compendium.pack.items.Item.outer.Item.inner',
      rolls: [{ total: 6, options: {} }],
    });
    const html = render(msg);
    expect(html.querySelector('.cac-recovery')).toBeNull();
    expect(html.querySelector('.apply-buttons')).not.toBeNull();
  });
});

describe('boutons du système', () => {
  it('sont retirés d’une carte de Recover, chez tous, pour ne pas soigner deux fois', () => {
    const html = render(recoverMessage(actor(undefined, { owner: false }), 6, { author: false }));
    expect(html.querySelector('.apply-buttons')).toBeNull();
  });

  it('restent sur une autre carte, qui n’a pas de fenêtre', () => {
    documents.set('Actor.a.Item.h', { system: { id: 'heal' }, actor: actor() });
    const html = render(message({ item: 'Actor.a.Item.h', rolls: [{ total: 6, options: {} }] }));
    expect(html.querySelector('.apply-buttons')).not.toBeNull();
    expect(html.querySelector('.cac-recovery')).toBeNull();
  });

  it.each([
    ['dont l’action a disparu', message({ item: 'Actor.a.Item.x', rolls: [{ total: 6 }] })],
    ['d’un jet quelconque', message({ rolls: [{ total: 6, options: {} }] })],
    ['sans jet', message()],
  ])('rien ne change sur une carte %s', (_name, msg) => {
    const html = render(msg);
    expect(html.querySelector('.apply-buttons')).not.toBeNull();
    expect(html.querySelector('.cac-recovery')).toBeNull();
  });
});

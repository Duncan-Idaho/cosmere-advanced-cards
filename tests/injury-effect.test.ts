// @vitest-environment jsdom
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

interface Effect {
  isCondition: boolean;
  stacks: number;
  statuses: Set<string>;
  update: ReturnType<typeof vi.fn>;
}

function effect(status: string, stacks = 1): Effect {
  const self: Effect = {
    isCondition: true,
    stacks,
    statuses: new Set([status]),
    update: vi.fn(async (data: Record<string, number>) => {
      self.stacks = data['system.stacks']!;
    }),
  };
  return self;
}

function actor({ owner = true, effects = [] as Effect[], immune = false } = {}) {
  const self = {
    isOwner: owner,
    appliedEffects: effects,
    toggleStatusEffect: vi.fn(async (status: string) => {
      if (immune) return false;
      const present = self.appliedEffects.find((e) => e.statuses.has(status));
      if (present) return true;
      const created = effect(status);
      self.appliedEffects.push(created);
      return created;
    }),
  };
  return self;
}

type Hook = (...args: unknown[]) => void;

let hooks: Map<string, Hook>;
let log: Map<string, ReturnType<typeof message>>;
let user: { isGM: boolean };
let table: { draw: ReturnType<typeof vi.fn> } | null;
let created: ReturnType<typeof vi.fn>;
let updateMessage: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.fn>;

function message({
  id = 'injury',
  type = 'vicious_injury' as string | null,
  actorSource = actor() as ReturnType<typeof actor> | null,
  author = false,
  visible = true,
  whisper = [] as string[],
  blind = false,
  flags = {} as Record<string, unknown>,
} = {}) {
  if (type) {
    flags['cosmere-rpg.injury.details'] = {
      flags: { 'cosmere-rpg': { 'injury-data': { type } } },
    };
  }
  return {
    id,
    isAuthor: author,
    isContentVisible: visible,
    actorSource,
    speaker: { actor: 'a' },
    whisper,
    blind,
    getFlag: (scope: string, key: string) => flags[`${scope}.${key}`],
    setFlag: vi.fn(async (scope: string, key: string, value: unknown) => {
      flags[`${scope}.${key}`] = value;
    }),
  };
}

/** Le message d'un jet d'effet. */
const effectMessage = (total: number, options: Parameters<typeof message>[0] = {}) =>
  message({
    id: 'effect',
    type: null,
    author: true,
    ...options,
    flags: {
      [`${ID}.injuryEffect`]: { source: 'injury', table: EFFECTS_TABLE_ID, total },
      ...options.flags,
    },
  });

function render(source: ReturnType<typeof message>) {
  const html = document.createElement('li');
  html.innerHTML =
    '<div class="message-content"><div class="chat-card"><div class="chat-card-tray"></div></div></div>';
  document.body.append(html);
  injuryEffect.onRenderCard(source as never, html);
  return html;
}

const rollButton = (html: HTMLElement) => html.querySelector<HTMLButtonElement>('.cac-injury-roll');
const applyButton = (html: HTMLElement) =>
  html.querySelector<HTMLButtonElement>('.cac-injury-apply');

/** Laisse finir le travail lancé par un clic. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  hooks = new Map();
  log = new Map();
  user = { isGM: false };
  warn = vi.fn();
  updateMessage = vi.fn();
  table = {
    draw: vi.fn(async () => ({ roll: { total: 4 }, results: [{ description: 'résultat' }] })),
  };
  created = vi.fn(async (data: { flags: Record<string, Record<string, unknown>> }) => {
    log.set('effect', message({ id: 'effect', type: null, flags: {} }));
    log.get('effect')!.getFlag = (scope, key) => data.flags[scope]?.[key];
  });
  vi.stubGlobal('game', {
    user,
    messages: {
      get: (id: string) => log.get(id),
      [Symbol.iterator]: () => log.values(),
    },
    settings: { register: vi.fn(), get: () => true },
    i18n: {
      localize: (key: string) => key,
      format: (key: string, data: object) => `${key} ${JSON.stringify(data)}`,
    },
  });
  vi.stubGlobal('CONFIG', {
    COSMERE: {
      statuses: Object.fromEntries(
        ['exhausted', 'slowed', 'disoriented', 'surprised'].map((s) => [s, { label: s }]),
      ),
    },
  });
  vi.stubGlobal('Hooks', { on: (name: string, callback: Hook) => hooks.set(name, callback) });
  vi.stubGlobal('ui', { notifications: { warn }, chat: { updateMessage } });
  vi.stubGlobal('ChatMessage', { create: created });
  vi.stubGlobal(
    'fromUuid',
    vi.fn(async (uuid: string) => (uuid === EFFECTS_TABLE_UUID ? table : null)),
  );
  injuryEffect.register();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('bouton « Jet d’effet »', () => {
  it('est proposé au propriétaire sur une carte de blessure, avant les cibles', () => {
    const html = render(message());
    expect(rollButton(html)).not.toBeNull();
    expect(rollButton(html)!.nextElementSibling?.className).toBe('chat-card-tray');
  });

  it.each([
    ['la mort', { type: 'death' }],
    ['une autre carte', { type: null }],
    ['qui ne possède pas l’acteur', { actorSource: actor({ owner: false }) }],
    ['un contenu caché', { visible: false }],
    ['un acteur disparu', { actorSource: null }],
  ])('est absent pour %s', (_case, options) => {
    expect(rollButton(render(message(options)))).toBeNull();
  });

  it('tire la table une fois, avec la visibilité de la carte', async () => {
    const source = message({ whisper: ['gm'], blind: true });
    log.set('injury', source);
    const html = render(source);
    rollButton(html)!.click();
    rollButton(html)!.click();
    await settle();

    expect(table!.draw).toHaveBeenCalledExactlyOnceWith({ displayChat: false });
    expect(created).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        speaker: { actor: 'a' },
        whisper: ['gm'],
        blind: true,
        rolls: [{ total: 4 }],
        flags: { [ID]: { injuryEffect: { source: 'injury', table: EFFECTS_TABLE_ID, total: 4 } } },
      }),
    );
    // Utilisé : il disparaît de la carte redessinée.
    expect(rollButton(render(source))).toBeNull();
  });

  it('ne tire pas si un autre client l’a fait entre-temps', async () => {
    const source = message();
    const html = render(source);
    log.set('effect', effectMessage(2));
    rollButton(html)!.click();
    await settle();
    expect(created).not.toHaveBeenCalled();
  });

  it('prévient si la table est introuvable', async () => {
    table = null;
    const html = render(message());
    rollButton(html)!.click();
    await settle();
    expect(warn).toHaveBeenCalledWith(`${KEY}.noTable {}`);
    expect(created).not.toHaveBeenCalled();
    expect(rollButton(html)!.disabled).toBe(false);
  });

  it('redessine la carte de blessure quand le jet arrive ou disparaît', () => {
    const source = message();
    log.set('injury', source);
    for (const hook of ['createChatMessage', 'deleteChatMessage']) {
      updateMessage.mockClear();
      hooks.get(hook)!(effectMessage(1));
      expect(updateMessage).toHaveBeenCalledExactlyOnceWith(source);
    }
    updateMessage.mockClear();
    hooks.get('createChatMessage')!(message());
    expect(updateMessage).not.toHaveBeenCalled();
  });
});

describe('pose de l’état', () => {
  async function apply(total: number, who = actor()) {
    const source = effectMessage(total, { actorSource: who });
    const html = render(source);
    applyButton(html)!.click();
    await settle();
    return source;
  }

  it.each([
    [1, 'exhausted', 1],
    [2, 'exhausted', 1],
    [3, 'exhausted', 2],
    [4, 'slowed', 1],
    [5, 'slowed', 1],
    [6, 'disoriented', 1],
    [7, 'surprised', 1],
  ])('tirage %i : %s', async (total, status, stacks) => {
    const who = actor();
    const source = await apply(total, who);
    expect(who.appliedEffects).toHaveLength(1);
    expect(who.appliedEffects[0]!.statuses).toEqual(new Set([status]));
    expect(who.appliedEffects[0]!.stacks).toBe(stacks);

    const html = render(source);
    expect(applyButton(html)).toBeNull();
    expect(html.querySelector('.cac-injury-applied')!.textContent).toContain(status);
  });

  it('tirage 8 et tirage inconnu : aucun bouton', () => {
    for (const total of [8, 12]) {
      const html = render(effectMessage(total));
      expect(html.querySelector('button, .cac-injury-applied')).toBeNull();
    }
  });

  it('ajoute les niveaux d’Exhausted à ceux présents', async () => {
    const present = effect('exhausted', 3);
    const who = actor({ effects: [present] });
    await apply(3, who);
    expect(present.stacks).toBe(5);
    expect(who.toggleStatusEffect).not.toHaveBeenCalled();
  });

  it('ne marque rien si l’acteur est immunisé', async () => {
    const source = await apply(4, actor({ immune: true }));
    expect(source.setFlag).not.toHaveBeenCalled();
  });

  it('ne pose qu’une fois, même en cliquant deux fois', async () => {
    const who = actor();
    const source = effectMessage(3, { actorSource: who });
    const html = render(source);
    applyButton(html)!.click();
    applyButton(html)!.click();
    await settle();
    applyButton(html)!.click();
    await settle();
    expect(who.appliedEffects[0]!.stacks).toBe(2);
  });

  it('prévient si l’écriture échoue', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const who = actor();
    who.toggleStatusEffect.mockRejectedValue(new Error('refus'));
    await apply(4, who);
    expect(warn).toHaveBeenCalledWith(`${KEY}.failed {}`);
  });

  it('n’est proposée qu’à qui peut écrire l’acteur et le message', () => {
    expect(applyButton(render(effectMessage(1, { author: false })))).toBeNull();
    expect(
      applyButton(render(effectMessage(1, { actorSource: actor({ owner: false }) }))),
    ).toBeNull();
    user.isGM = true;
    expect(applyButton(render(effectMessage(1, { author: false })))).not.toBeNull();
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
      ...['roll', 'title', 'apply', 'applied', 'noTable', 'failed'].map((k) => `${KEY}.${k}`),
      `${ID}.settings.injuryEffect.name`,
      `${ID}.settings.injuryEffect.hint`,
    ];
    for (const lang of [en, fr]) {
      for (const key of keys) expect(lang).toHaveProperty([key]);
    }
  });
});

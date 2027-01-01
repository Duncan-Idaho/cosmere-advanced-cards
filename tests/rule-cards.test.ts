// @vitest-environment jsdom
// Les cartes des règles du socle (#137) : ce qui en donne une, à qui, son bouton, son annulation ; puis le rappel
// « Reprendre conscience » et la blessure ajoutée une seule fois par carte.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import type { RuleEvent } from '../src/ces';
import * as injuryOnce from '../src/features/injury-once';
import * as regain from '../src/features/regain-consciousness';
import { askAfflicted } from '../src/features/afflicted/ask';
import { addAfflictButtons } from '../src/features/afflicted/card';
import * as ruleCards from '../src/features/rule-cards';
import { cesDouble, type CesDouble } from './ces-double';

vi.mock('../src/features/afflicted/ask', () => ({ askAfflicted: vi.fn(async () => null) }));

const ID = 'cosmere-advanced-cards';

interface Data {
  content: string;
  whisper: string[];
  blind?: boolean;
  flags: Record<string, Record<string, unknown>>;
}

let ces: CesDouble;
let settings: Map<string, unknown>;
let messages: StoredCard[];
let documents: Map<string, object>;
let users: { id: string; isGM: boolean }[] & { activeGM?: object | null };
let combats: { id: string; combatants: object[] }[];
let warn: ReturnType<typeof vi.fn>;
let modifiable: boolean;
let user: { id: string; isGM: boolean };

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

type StoredCard = ReturnType<typeof message>;

function message(data: Data, id: string = `msg${messages.length}`) {
  return {
    id,
    data,
    isContentVisible: true,
    canUserModify: () => modifiable,
    whisper: data.whisper,
    blind: !!data.blind,
    hasSkillTest: true,
    d20Rolls: [{ total: 15 }],
    damageRolls: [{ options: {} }],
    getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
    update: vi.fn(async (changes: Partial<Data>) => void Object.assign(data, changes)),
  };
}

interface Hero {
  uuid: string;
  name: string;
  type: string;
  isOwner: boolean;
  statuses: Set<string>;
  system: { resources: { hea: { value: number } } };
  effects: Map<string, object>;
  items: object[];
  useItem: ReturnType<typeof vi.fn>;
  flags: Map<string, unknown>;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<void>;
  testUserPermission(user: { id: string }): boolean;
}

const hero: Hero = {
  uuid: 'Actor.hero',
  name: 'Kal <b>',
  type: 'character',
  isOwner: true,
  statuses: new Set<string>(),
  system: { resources: { hea: { value: 3 } } },
  effects: new Map<string, object>(),
  items: [] as object[],
  useItem: vi.fn(async () => {}),
  flags: new Map<string, unknown>(),
  getFlag: (_: string, key: string) => hero.flags.get(key),
  setFlag: async (_: string, key: string, value: unknown) => void hero.flags.set(key, value),
  testUserPermission: ({ id }: { id: string }) => id !== 'other',
};

beforeEach(() => {
  ces = cesDouble();
  settings = new Map<string, unknown>([
    ['ruleCards', true],
    ['zeroHealth', true],
    ['healActions', true],
    ['afflictedButton', true],
    ['regainConsciousness', true],
  ]);
  messages = [];
  modifiable = true;
  user = { id: 'gm', isGM: true };
  combats = [];
  warn = vi.fn();
  Object.assign(hero, { type: 'character', isOwner: true, items: [] });
  hero.statuses.clear();
  hero.effects.clear();
  hero.flags.clear();
  hero.system.resources.hea.value = 3;
  hero.useItem.mockClear();
  documents = new Map<string, object>([[hero.uuid, hero]]);
  users = Object.assign(
    [
      { id: 'gm', isGM: true },
      { id: 'me', isGM: false },
      { id: 'other', isGM: false },
    ],
    { activeGM: {} },
  );
  vi.stubGlobal('game', {
    user,
    i18n: { format: text, localize: text },
    modules: ces.modules,
    settings: { get: (_: string, key: string) => settings.get(key) },
    users,
    combats,
    messages: {
      get contents() {
        return messages;
      },
      get: (id: string) => messages.find((one) => one.id === id),
    },
  });
  vi.stubGlobal('CONFIG', { COSMERE: { statuses: { prone: { label: 'Prone' } } } });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('fromUuid', async (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: Data) => void messages.push(message(data)),
  });
});

afterEach(() => vi.unstubAllGlobals());

const event = (
  rule: string,
  { phase = 'done', mode = 'manual', data = {}, ...rest }: Record<string, unknown> = {},
) =>
  ({
    rule,
    phase,
    mode,
    label: `label ${rule}`,
    changes: [],
    undo: [],
    request: { rule, actor: hero.uuid, data },
    ...rest,
  }) as unknown as RuleEvent;

const due = (rule: string, data: object = {}) => event(rule, { phase: 'due', data });

function render(index = messages.length - 1): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = messages[index]!.data.content;
  for (const feature of [ruleCards, regain]) {
    feature.onRenderCard(messages[index] as unknown as ChatMessage, html);
  }
  return html;
}
const click = async (html: HTMLElement) => {
  html.querySelector('button')!.click();
  await new Promise((resolve) => setTimeout(resolve));
};

describe('règle en manuel', () => {
  it('une carte pour les propriétaires, dont le bouton joue la demande une fois', async () => {
    hero.statuses.add('unconscious');
    await ruleCards.onRule(due('health.recover'), true);
    expect(messages[0]!.whisper).toEqual(['gm', 'me']);
    const card = render();
    expect(card.textContent).toContain('label health.recover');
    await click(card);
    expect(ces.api.rules.run).toHaveBeenCalledExactlyOnceWith({
      rule: 'health.recover',
      actor: hero.uuid,
      data: {},
    });
    expect(card.querySelector('button')!.disabled).toBe(true);
  });

  it('la règle jouée change la carte en attente, sans en ajouter une', async () => {
    hero.statuses.add('unconscious');
    await ruleCards.onRule(due('health.recover'), true);
    await ruleCards.onRule(event('health.recover', { label: 'fait' }), true);
    expect(messages).toHaveLength(1);
    expect(render().textContent).toContain('fait');
    expect(render().querySelector('button')).toBeNull();
  });

  it('carte écrite par un autre : son bouton se grise, une nouvelle carte dit ce qui a été fait', async () => {
    await ruleCards.onRule(due('injury.state'), true);
    modifiable = false;
    await ruleCards.onRule(event('injury.state', { label: 'fait' }), true);
    expect(messages[0]!.update).not.toHaveBeenCalled();
    expect(render(0).querySelector('button')!.disabled).toBe(true);
    expect(messages).toHaveLength(2);
    expect(render(1).textContent).toContain('fait');
  });

  it('adversaire : au MJ seul, masquée au joueur qui l’a écrite', async () => {
    hero.type = 'adversary';
    hero.statuses.add('unconscious');
    await ruleCards.onRule(due('health.recover'), true);
    expect(messages[0]!.whisper).toEqual(['gm']);
    expect(messages[0]!.data.flags[ID]!.gmOnly).toBe(true);
    expect(render().querySelector('button')).not.toBeNull();
    user.isGM = false;
    expect(render().style.display).toBe('none');
    expect(render().querySelector('button')).toBeNull();
  });

  describe('action.maintain', () => {
    const item = 'Actor.hero.Item.tap';
    const use = () => {
      const on = vi.fn();
      vi.stubGlobal('Hooks', { on, call: () => true });
      vi.stubGlobal('game', {
        ...(globalThis as unknown as { game: object }).game,
        settings: { register: () => {}, get: (_: string, key: string) => settings.get(key) },
      });
      ruleCards.register();
      return on.mock.calls.find(([name]) => name === 'cosmere-rpg.useItem')![1] as (
        used: object,
      ) => void;
    };
    const used = () => ({ uuid: item, actor: hero });
    const button = (card: HTMLElement) => card.querySelector('button')!;

    it('une carte pour les propriétaires, dont le bouton joue la demande', async () => {
      await ruleCards.onRule(due('action.maintain', { item }), true);
      expect(messages[0]!.whisper).toEqual(['gm', 'me']);
      const card = render();
      expect(card.textContent).toContain('label action.maintain');
      expect(button(card).textContent).toContain('Maintain');
      await click(card);
      expect(ces.api.rules.run).toHaveBeenCalledExactlyOnceWith({
        rule: 'action.maintain',
        actor: hero.uuid,
        data: { item },
      });
      expect(button(card).disabled).toBe(true);
    });

    it('refusé ou non payé : le bouton reste, et l’avertissement le dit', async () => {
      ces.api.rules.run.mockResolvedValueOnce(null);
      await ruleCards.onRule(due('action.maintain', { item }), true);
      const card = render();
      await click(card);
      expect(button(card).disabled).toBe(false);
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        text('cosmere-advanced-cards.ruleCards.notMaintained'),
      );
    });

    it('action utilisée depuis la fiche : le bouton se grise, et la carte le dit', async () => {
      const onUse = use();
      await ruleCards.onRule(due('action.maintain', { item }), true);
      expect(button(render()).disabled).toBe(false);
      onUse({ uuid: 'Actor.hero.Item.other', actor: hero });
      await new Promise((resolve) => setTimeout(resolve));
      expect(button(render()).disabled).toBe(false);
      onUse(used());
      await new Promise((resolve) => setTimeout(resolve));
      expect(button(render()).disabled).toBe(true);
      expect(render().textContent).toContain(text('cosmere-advanced-cards.ruleCards.used'));
    });

    it('maintenue par qui ne peut pas changer la carte : grisée, sans seconde carte', async () => {
      await ruleCards.onRule(due('action.maintain', { item }), true);
      modifiable = false;
      await ruleCards.onRule(event('action.maintain', { data: { item }, label: 'fait' }), true);
      expect(messages).toHaveLength(1);
      expect(button(render()).disabled).toBe(true);
    });

    it('en auto, maintenue par la fenêtre du socle : pas de carte', async () => {
      await ruleCards.onRule(event('action.maintain', { mode: 'auto', data: { item } }), true);
      expect(messages).toHaveLength(0);
    });
  });

  it.each([
    'health.zero',
    'exhausted.longRest',
    'empowered.refill',
    'empowered.rest',
    'surprised.turnEnd',
    'afflicted.turnEnd',
    'braced.end',
    'stance.combatEnd',
  ])('%s : pas de carte, il n’y en avait pas avant le socle', async (rule) => {
    await ruleCards.onRule(due(rule), true);
    expect(messages).toEqual([]);
  });

  it('le retour au-dessus de 0 suit le réglage de la santé à 0, les autres le leur', async () => {
    settings.set('zeroHealth', false);
    await ruleCards.onRule(due('health.recover'), true);
    await ruleCards.onRule(due('injury.state'), false);
    expect(messages).toEqual([]);
    settings.set('zeroHealth', true);
    await ruleCards.onRule(due('health.recover'), false);
    expect(messages).toHaveLength(1);
  });

  it('bouton grisé quand il n’a plus lieu d’être, absent pour qui n’a pas le personnage', async () => {
    hero.statuses.add('unconscious');
    await ruleCards.onRule(due('health.recover'), true);
    hero.system.resources.hea.value = 0;
    expect(render().querySelector('button')!.disabled).toBe(true);
    hero.isOwner = false;
    expect(render().querySelector('button')).toBeNull();
  });

  it.each([
    [
      'sans MJ actif',
      () => {
        users.activeGM = null;
        ces.api.rules.run.mockResolvedValue(null);
      },
    ],
    ['le socle ne joue rien', () => ces.api.rules.run.mockResolvedValue(null)],
  ])('%s : il le dit, et le bouton resservira', async (_, arrange) => {
    await ruleCards.onRule(due('injury.state'), true);
    arrange();
    const card = render();
    await click(card);
    expect(warn).toHaveBeenCalledOnce();
    expect(card.querySelector('button')!.disabled).toBe(false);
  });

  it('sans MJ actif, l’effet d’une blessure se joue chez qui clique', async () => {
    await ruleCards.onRule(due('injury.state'), true);
    users.activeGM = null;
    await click(render());
    expect(ces.api.rules.run).toHaveBeenCalledOnce();
    expect(warn).not.toHaveBeenCalled();
  });

  it('la blessure suit la visibilité de sa carte', async () => {
    messages.push(message({ content: '', whisper: ['gm'], blind: true, flags: {} }, 'source'));
    await ruleCards.onRule(due('injury.state', { message: 'source' }), true);
    expect(messages[1]!.data).toMatchObject({ whisper: ['gm'], blind: true });
  });
});

describe('état posé par un pouvoir', () => {
  const POWER = 'Item.power';
  const rule = (on: string) => ({
    from: 'text',
    applies: [{ status: 'prone', target: 'targets', on }],
  });
  const request = due('action.use', { item: POWER, targets: ['Actor.t0', 'Actor.t1'] });
  let interact: (message: unknown, event: unknown) => void;
  let actorClass: { prototype: { uuid?: string; applyDamage(...args: unknown[]): unknown } };

  beforeEach(() => {
    settings.set('statesOnDamage', true);
    documents.set(POWER, {
      uuid: POWER,
      name: 'Trip',
      system: { id: 'trip', damage: { formula: '1d4' }, description: { value: '' } },
    });
    documents.set('Actor.t0', { uuid: 'Actor.t0', name: 'Axe' });
    documents.set('Actor.t1', { uuid: 'Actor.t1', name: 'Brute' });
    actorClass = { prototype: { applyDamage: async () => {} } };
    vi.stubGlobal('Hooks', {
      on: (name: string, callback: typeof interact) => {
        if (name === 'cosmere-rpg.chatMessageInteract') interact = callback;
      },
      call: () => true,
    });
    ruleCards.watchStrikes(actorClass);
    const card = message(
      { content: '', whisper: [], flags: { 'cosmere-rpg': { 'message.item': POWER } } },
      'attack',
    );
    Object.assign(card, {
      useGraze: false,
      setFlag: async (scope: string, key: string, value: unknown) =>
        void ((card.data.flags[scope] ??= {})[key] = value),
    });
    messages.push(card);
  });

  /** Le clic sur un bouton de la carte d'attaque, puis les dégâts que le système inflige. */
  async function damage(uuids: string[], { graze = false, multiplier = '1', item = POWER } = {}) {
    const card = Object.assign(messages[0]!, { useGraze: graze });
    interact(card, { currentTarget: { dataset: { action: 'apply-damage', multiplier } } });
    await Promise.all(
      uuids.map((uuid) =>
        actorClass.prototype.applyDamage.call({ uuid } as never, [], {
          originatingItem: { uuid: item },
        }),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve));
  }

  const targetsRun = () =>
    (ces.api.rules.run.mock.calls as unknown as [{ data: { targets: string[] } }][]).map(
      ([asked]) => asked.data.targets,
    );

  it.each([
    ['hit', 'appliesOnHit'],
    ['graze', 'appliesOnGraze'],
    ['use', 'applies'],
  ])('%s : la carte dit à quelle condition', async (on, key) => {
    ces.api.catalog.find.mockReturnValue(rule(on));
    await ruleCards.onRule(request, true);
    expect(render().textContent).toContain(
      text(`${ID}.ruleCards.${key}`, { status: 'Prone', names: 'Axe, Brute' }),
    );
  });

  it('le corps d’une infusion n’est ni dit par la carte ni attendu des dégâts', async () => {
    ces.api.catalog.find.mockReturnValue(rule('infuse'));
    await ruleCards.onRule(request, true);
    expect(render().textContent).not.toContain('Prone');
    await damage(['Actor.t1']);
    expect(targetsRun()).toEqual([]);
  });

  it('à la touche, en automatique : chaque cible reçoit l’état à ses dégâts, un effleurement non', async () => {
    ces.api.catalog.find.mockReturnValue(rule('hit'));
    await ruleCards.onRule(request, true);
    await damage(['Actor.t1'], { graze: true });
    expect(targetsRun()).toEqual([]);
    await damage(['Actor.t0']);
    await damage(['Actor.t0'], { multiplier: '2' });
    expect(targetsRun()).toEqual([['Actor.t0']]);
    expect(render(1).querySelector('button')).toBeNull();
  });

  it('à la touche ou à l’effleurement : les deux comptent, cible par cible', async () => {
    ces.api.catalog.find.mockReturnValue(rule('graze'));
    await ruleCards.onRule(request, true);
    await damage(['Actor.t0'], { graze: true });
    await damage(['Actor.t1'], { multiplier: '0.5' });
    expect(targetsRun()).toEqual([['Actor.t0'], ['Actor.t1']]);
    const card = render(1);
    expect(card.querySelector('.cac-struck-hit')!.textContent).toContain('Brute');
    expect(card.querySelector('.cac-struck-graze')!.textContent).toContain('Axe');
  });

  it('des soins ou les dégâts d’un autre objet ne notent rien', async () => {
    ces.api.catalog.find.mockReturnValue(rule('graze'));
    await ruleCards.onRule(request, true);
    await damage(['Actor.t0'], { multiplier: '-1' });
    await damage(['Actor.t0'], { item: 'Item.other' });
    expect(targetsRun()).toEqual([]);
  });

  it('en manuel : le bouton pose sur les cibles notées, et ressert pour les suivantes', async () => {
    settings.set('statesOnDamage', false);
    ces.api.catalog.find.mockReturnValue(rule('graze'));
    await ruleCards.onRule(request, true);
    await click(render(1));
    expect(warn).toHaveBeenCalledOnce();
    await damage(['Actor.t0']);
    expect(targetsRun()).toEqual([]);
    await click(render(1));
    await damage(['Actor.t1'], { graze: true });
    // Le socle annonce la règle jouée : la carte reste en attente.
    await ruleCards.onRule(event('action.use', { data: request.request.data }), true);
    const card = render(1);
    await click(card);
    expect(targetsRun()).toEqual([['Actor.t0'], ['Actor.t1']]);
    expect(card.querySelector('button')!.disabled).toBe(false);
    expect(messages).toHaveLength(2);
  });

  it('sans dégâts à infliger : le bouton pose sur toutes les cibles', async () => {
    documents.set(POWER, { uuid: POWER, name: 'Trip', system: { id: 'trip' } });
    ces.api.catalog.find.mockReturnValue(rule('hit'));
    await ruleCards.onRule(request, true);
    await click(render(1));
    expect(ces.api.rules.run).toHaveBeenCalledWith(request.request);
  });

  it('à l’usage : toutes les cibles, sans regarder l’attaque', async () => {
    ces.api.catalog.find.mockReturnValue(rule('use'));
    await ruleCards.onRule(request, true);
    await click(render(1));
    expect(ces.api.rules.run).toHaveBeenCalledWith(request.request);
  });

  it('un pouvoir qui ne pose qu’Afflicted a déjà son bouton', async () => {
    ces.api.catalog.find.mockReturnValue({
      from: 'text',
      applies: [{ status: 'afflicted', target: 'targets', on: 'hit' }],
    });
    await ruleCards.onRule(request, true);
    expect(messages).toHaveLength(1);
    settings.set('afflictedButton', false);
    await ruleCards.onRule(request, true);
    expect(messages).toHaveLength(2);
  });
});

describe('ce qu’une action a posé (#190)', () => {
  const GRAPPLE = 'Item.grapple';
  const effects = new Map<string, { origin?: string; system?: object }>();
  const asked = (targets: string[]) => ({ item: GRAPPLE, targets, only: 'offered' });
  const UUID = (target: string) => `${target}.ActiveEffect.cond`;
  const change = (actor: string, more: object = {}) => ({
    actor,
    status: 'prone',
    change: 'applied',
    before: null,
    after: { effect: UUID(actor), label: 'Prone', level: 1 },
    undo: null,
    ...more,
  });
  const place = async (targets: string[], changes: object[] = targets.map((t) => change(t))) => {
    for (const target of targets) effects.set(target, { origin: GRAPPLE });
    await ruleCards.onRule(event('action.use', { data: asked(targets), changes }), true);
  };
  const undoButtons = (html: HTMLElement) => [
    ...html.querySelectorAll<HTMLButtonElement>('button.cac-rule-undo'),
  ];
  const press = async (button: HTMLButtonElement) => {
    button.click();
    await new Promise((resolve) => setTimeout(resolve));
  };

  beforeEach(() => {
    effects.clear();
    documents.set(GRAPPLE, { uuid: GRAPPLE, name: 'Grapple', system: { id: 'grapple' } });
    for (const [uuid, name] of [
      ['Actor.t0', 'Axe'],
      ['Actor.t1', 'Brute'],
    ] as const) {
      documents.set(uuid, {
        uuid,
        name,
        isOwner: false,
        effects: { get: (id: string) => (id === 'cond' ? effects.get(uuid) : undefined) },
      });
    }
    ces.api.catalog.find.mockReturnValue({
      from: 'text',
      applies: [{ status: 'prone', target: 'targets', on: 'hit' }],
    });
    vi.stubGlobal('ui', { notifications: { warn }, chat: { updateMessage: vi.fn() } });
  });

  it('effet qui dépend du jet : le MJ l’applique, le joueur lit que c’est à lui', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    expect(render().querySelector('button.cac-rule-run')).not.toBeNull();
    user.isGM = false;
    expect(render().querySelector('button')).toBeNull();
    expect(render().textContent).toContain(en['cosmere-advanced-cards.ruleCards.gmApplies']);
  });

  it('le joueur garde le bouton pour ses personnages, et pour un effet sans jet', async () => {
    user.isGM = false;
    await ruleCards.onRule(due('action.use', asked([hero.uuid])), true);
    expect(render().querySelector('button.cac-rule-run')).not.toBeNull();
    ces.api.catalog.find.mockReturnValue({
      from: 'text',
      applies: [{ status: 'prone', target: 'targets', on: 'use' }],
    });
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    expect(render().querySelector('button.cac-rule-run')).not.toBeNull();
  });

  it('la carte dit l’état et la cible ; « Annuler » retire cet effet, puis se grise', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    await place(['Actor.t0']);
    expect(messages).toHaveLength(1);
    const card = render();
    expect(card.textContent).toContain('Prone placed on Axe.');
    expect(card.textContent).not.toContain('label action.use');
    const [button] = undoButtons(card);
    await press(button!);
    expect(ces.api.states.remove).toHaveBeenCalledExactlyOnceWith(
      'Actor.t0',
      UUID('Actor.t0'),
      undefined,
    );
    effects.clear();
    expect(render().textContent).toContain('Prone placed on Axe (removed).');
    expect(undoButtons(render())[0]!.disabled).toBe(true);
    hero.isOwner = false;
    expect(undoButtons(render())).toEqual([]);
  });

  it('plusieurs cibles : un bouton par cible', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0', 'Actor.t1'])), true);
    await place(['Actor.t0', 'Actor.t1']);
    const buttons = undoButtons(render());
    expect(buttons.map((one) => one.textContent!.trim())).toEqual(['Undo: Axe', 'Undo: Brute']);
    await press(buttons[1]!);
    expect(ces.api.states.remove).toHaveBeenCalledExactlyOnceWith(
      'Actor.t1',
      UUID('Actor.t1'),
      undefined,
    );
  });

  it('un état que la cible avait déjà ne s’annule pas', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    const instance = { effect: UUID('Actor.t0'), label: 'Prone', level: 1 };
    await place(['Actor.t0'], [change('Actor.t0', { before: instance })]);
    expect(render().textContent).toContain('label action.use');
    expect(undoButtons(render())).toEqual([]);
  });

  it('l’état reposé autrement, ou par une carte plus récente, n’est plus à cette carte', async () => {
    for (let index = 0; index < 2; index++) {
      await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
      await place(['Actor.t0']);
    }
    expect(undoButtons(render(0))[0]!.disabled).toBe(true);
    expect(undoButtons(render(1))[0]!.disabled).toBe(false);
    effects.set('Actor.t0', {});
    expect(undoButtons(render(1))[0]!.disabled).toBe(true);
  });

  it('un état refait par la même action : annuler le retire sans remettre l’ancien', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    const before = { effect: UUID('Actor.t0'), label: 'Prone', level: 1 };
    const undo = { type: 'restoreState', actor: 'Actor.t0', effect: { _id: 'cond', name: 'P' } };
    await place(
      ['Actor.t0'],
      [change('Actor.t0', { change: 'removed', before, after: null, undo }), change('Actor.t0')],
    );
    await press(undoButtons(render())[0]!);
    expect(ces.api.states.remove).toHaveBeenCalledOnce();
    expect(ces.api.states.restore).not.toHaveBeenCalled();
  });

  it('un état retiré par l’action est remis', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    const before = { effect: UUID('Actor.t0'), label: 'Prone', level: 1 };
    const undo = {
      type: 'restoreState',
      actor: 'Actor.t0',
      effect: { _id: 'cond', name: 'P', statuses: ['prone'] },
    };
    const changes = [change('Actor.t0', { change: 'removed', before, after: null, undo })];
    await ruleCards.onRule(event('action.use', { data: asked(['Actor.t0']), changes }), true);
    expect(render().textContent).toContain('Prone removed from Axe.');
    await press(undoButtons(render())[0]!);
    expect(ces.api.states.restore).toHaveBeenCalledExactlyOnceWith(undo);
  });

  it('niveaux d’Exhausted ajoutés : seuls ceux-là se retirent', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    const level = (level: number) => ({ effect: UUID('Actor.t0'), label: 'Exhausted', level });
    await place(
      ['Actor.t0'],
      [
        change('Actor.t0', {
          status: 'exhausted',
          change: 'level',
          before: level(2),
          after: level(3),
        }),
      ],
    );
    effects.set('Actor.t0', { system: { stacks: 3 } });
    await press(undoButtons(render())[0]!);
    expect(ces.api.states.remove).toHaveBeenCalledExactlyOnceWith('Actor.t0', UUID('Actor.t0'), {
      levels: 1,
    });
  });

  it('annulation refusée faute de MJ : le bouton resservira', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    await place(['Actor.t0']);
    ces.api.states.remove.mockResolvedValueOnce({ ok: false, refused: 'noGM' });
    const [button] = undoButtons(render());
    await press(button!);
    expect(button!.disabled).toBe(false);
  });

  it('carte d’un autre, qu’on ne peut pas changer : une nouvelle dit ce qui a été posé', async () => {
    await ruleCards.onRule(due('action.use', asked(['Actor.t0'])), true);
    modifiable = false;
    await place(['Actor.t0']);
    expect(messages).toHaveLength(2);
    expect(messages[1]!.whisper).toEqual(['gm', 'me']);
    expect(render(1).textContent).toContain('Prone placed on Axe.');
  });

  it('en attente des dégâts : la carte le dit, puis nomme chaque cible servie, même de suite', async () => {
    settings.set('statesOnDamage', true);
    documents.set(GRAPPLE, {
      uuid: GRAPPLE,
      name: 'Cheap Shot',
      system: { id: 'cheap', damage: { formula: '1d4' } },
    });
    const waiting = en['cosmere-advanced-cards.ruleCards.onDamage'];
    await ruleCards.onRule(due('action.use', asked(['Actor.t0', 'Actor.t1'])), true);
    expect(render().textContent).toContain(waiting);
    await place(['Actor.t0']);
    expect(render().textContent).toContain(waiting);
    await Promise.all([place(['Actor.t0']), place(['Actor.t1'])]);
    const card = render();
    expect(messages).toHaveLength(1);
    expect(card.textContent).not.toContain(waiting);
    expect([...card.querySelectorAll('.cac-rule-placed')].map((one) => one.textContent)).toEqual([
      'Prone placed on Axe.',
      'Prone placed on Brute.',
    ]);
    expect(undoButtons(card)).toHaveLength(2);
  });
});

describe('Afflicted sans montant sur l’objet', () => {
  // Le socle rend une valeur vide pour un effet sans montant, et propose alors l'état au lieu de le poser (1.6.0).
  const rule = {
    from: 'item',
    applies: [
      { status: 'afflicted', target: 'targets', on: 'use', value: { formula: '', damageType: '' } },
    ],
  };
  const item = { uuid: 'Item.venom', name: 'Venom', system: { description: { value: '' } } };

  beforeEach(() => {
    ces.api.catalog.find.mockReturnValue(rule);
    ces.api.rules.mode.mockReturnValue('auto');
    documents.set(item.uuid, item);
  });

  it('en auto, la carte du pouvoir garde son bouton, qui demandera le montant', () => {
    const html = document.createElement('li');
    html.innerHTML = '<div class="chat-card"></div>';
    addAfflictButtons(
      {
        ...message({
          content: '',
          whisper: [],
          flags: { 'cosmere-rpg': { 'message.item': item.uuid } },
        }),
        actorSource: { ...hero, system: { resources: { foc: { value: 3 } } } },
        itemSource: item,
      } as never,
      html,
    );
    expect(html.querySelector('button.cac-afflict')!.textContent).toContain('[…]');
  });

  it.each([
    [{ partialValue: { formula: '3' } }, '3', 'vital'],
    [{ partialValue: { damageType: 'energy' } }, '1d8', 'energy'],
    [{ value: { formula: '2d4', damageType: '' } }, '2d4', 'vital'],
  ])('la saisie propose ce que le socle a lu : %j', async (read, formula, damageType) => {
    const venom = {
      ...item,
      system: { description: { value: '<p>The target becomes Afflicted [ [[/r 1d8]] ].</p>' } },
    };
    ces.api.catalog.find.mockReturnValue({
      from: 'text',
      applies: [{ status: 'afflicted', target: 'targets', on: 'use', ...read }],
    });
    const html = document.createElement('li');
    html.innerHTML = '<div class="chat-card"></div>';
    addAfflictButtons(
      {
        ...message({
          content: '',
          whisper: [],
          flags: { 'cosmere-rpg': { 'message.item': venom.uuid } },
        }),
        actorSource: { ...hero, system: { resources: { foc: { value: 3 } } } },
        itemSource: venom,
      } as never,
      html,
    );
    const target = { name: 'Axe', isOwner: true, system: { defenses: { phy: { value: 0 } } } };
    Object.assign(user, { targets: new Set([{ actor: target }]) });
    html.querySelector<HTMLButtonElement>('button.cac-afflict')!.click();
    await vi.waitFor(() =>
      expect(askAfflicted).toHaveBeenLastCalledWith(expect.any(String), { formula, damageType }),
    );
  });

  it('la carte de la règle le dit encore à poser', async () => {
    settings.set('afflictedButton', false);
    documents.set('Actor.t0', { uuid: 'Actor.t0', name: 'Axe' });
    await ruleCards.onRule(
      due('action.use', { item: item.uuid, targets: ['Actor.t0'], only: 'offered' }),
      true,
    );
    expect(render().textContent).toContain('Axe');
  });
});

describe('règle jouée par le socle', () => {
  it.each([
    ['surprised.turnEnd', []],
    ['empowered.refill', []],
    ['empowered.rest', []],
    ['exhausted.longRest', ['gm', 'me']],
  ])('%s : sa phrase, à %j', async (rule, whisper) => {
    await ruleCards.onRule(event(rule), true);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.whisper).toEqual(whisper);
    expect(render().textContent).toContain(`label ${rule}`);
    expect(render().querySelector('button')).toBeNull();
  });

  it('réglage coupé : rien', async () => {
    await ruleCards.onRule(event('surprised.turnEnd'), false);
    expect(messages).toEqual([]);
  });

  it('annulation : une fois, tant que l’état n’est pas revenu', async () => {
    const token = { actor: hero.uuid, effect: { _id: 'e1', name: 'S', statuses: ['surprised'] } };
    await ruleCards.onRule(event('surprised.turnEnd', { undo: [token] }), true);
    await click(render());
    expect(ces.api.states.restore).toHaveBeenCalledExactlyOnceWith(token);
    hero.effects.set('e1', { statuses: new Set(['surprised']), system: {} });
    expect(render().querySelector('button')!.disabled).toBe(true);
  });

  it('niveau d’Exhausted baissé : annulable tant qu’il est plus bas', async () => {
    const token = {
      actor: hero.uuid,
      effect: { _id: 'e2', statuses: ['exhausted'], system: { stacks: 3 } },
    };
    await ruleCards.onRule(event('exhausted.longRest', { undo: [token] }), true);
    const effect = { statuses: new Set(['exhausted']), system: { stacks: 2 } };
    hero.effects.set('e2', effect);
    expect(render().querySelector('button')!.disabled).toBe(false);
    effect.system.stacks = 3;
    expect(render().querySelector('button')!.disabled).toBe(true);
  });

  it('combattant caché : à ses propriétaires, au MJ seul pour un adversaire ; visible par un de ses jetons : à tous', async () => {
    const own = { actor: { uuid: hero.uuid } };
    combats.push({ id: 'c', combatants: [{ id: '1', hidden: true, ...own }] });
    await ruleCards.onRule(event('surprised.turnEnd'), true);
    expect(messages[0]!.whisper).toEqual(['gm', 'me']);
    hero.type = 'adversary';
    await ruleCards.onRule(event('surprised.turnEnd'), true);
    expect(messages[1]!.whisper).toEqual(['gm']);
    expect(messages[1]!.data.flags[ID]!.gmOnly).toBe(true);
    combats[0]!.combatants.push({ id: '2', hidden: false, ...own });
    await ruleCards.onRule(event('surprised.turnEnd'), true);
    expect(messages[2]!.whisper).toEqual([]);
    expect(messages[2]!.data.flags[ID]!.gmOnly).toBeUndefined();
  });

  it('dégâts d’Afflicted illisibles, en auto : un rappel à tous, sans bouton', async () => {
    await ruleCards.onRule(event('afflicted.turnEnd', { phase: 'due', mode: 'auto' }), true);
    expect(messages[0]!.whisper).toEqual([]);
    expect(render().querySelector('button')).toBeNull();
  });

  it('textes présents dans les deux langues', () => {
    const keys = (lang: object) => Object.keys(lang).filter((key) => key.includes('.ruleCards.'));
    expect(keys(en).length).toBeGreaterThan(5);
    expect(keys(fr)).toEqual(keys(en));
  });
});

describe('rappel « Reprendre conscience »', () => {
  const turnEnd = { step: 'turnEnd', actor: hero.uuid } as never;

  it('à la fin du tour d’un personnage Unconscious, pour lui et le MJ', async () => {
    await regain.remind(turnEnd);
    expect(messages).toEqual([]);
    hero.statuses.add('unconscious');
    await regain.remind({ step: 'turnStart', actor: hero.uuid } as never);
    expect(messages).toEqual([]);
    await regain.remind(turnEnd);
    expect(messages[0]!.whisper).toEqual(['gm', 'me']);
    hero.type = 'adversary';
    await regain.remind(turnEnd);
    expect(messages).toHaveLength(1);
  });

  it('le bouton utilise l’action du socle', async () => {
    hero.statuses.add('unconscious');
    const action = { system: { id: 'ces-regain-consciousness' } };
    hero.items = [action];
    await regain.remind(turnEnd);
    await click(render());
    expect(hero.useItem).toHaveBeenCalledWith(action);
    expect(ces.api.states.remove).not.toHaveBeenCalled();
  });

  /** Comme le système : le hook ne part que si l’action est utilisée ; en manuel, le socle annonce alors la règle. */
  function usable(used = true) {
    const hooks = new Map<string, (item: object) => void>();
    vi.stubGlobal('Hooks', {
      on: (name: string, callback: (item: object) => void) => (hooks.set(name, callback), 1),
      off: (name: string) => hooks.delete(name),
      call: () => true,
    });
    const action = { uuid: 'Item.regain', system: { id: 'ces-regain-consciousness' } };
    const request = { rule: 'action.use', actor: hero.uuid, data: { item: action.uuid } };
    hero.items = [action];
    hero.useItem.mockImplementationOnce(async () => {
      if (!used) return;
      hooks.get('cosmere-rpg.useItem')!(action);
      if (ces.api.rules.mode() === 'manual') {
        await ruleCards.onRule(due('action.use', { item: action.uuid }), true);
      }
    });
    return { request, hooks };
  }

  async function clickReminder() {
    hero.statuses.add('unconscious');
    await regain.remind(turnEnd);
    const card = render(0);
    await click(card);
    return card.querySelector('button')!;
  }

  it('en manuel, le clic joue aussi la règle, sans seconde carte', async () => {
    const { request, hooks } = usable();
    ces.api.rules.run.mockImplementationOnce(async () => {
      hero.statuses.delete('unconscious');
      return { phase: 'done' };
    });
    const button = await clickReminder();
    expect(ces.api.rules.run).toHaveBeenCalledExactlyOnceWith(request);
    expect(messages).toHaveLength(1);
    expect(button.disabled).toBe(true);
    expect(hooks.size).toBe(0);
    // Ensuite, l’action utilisée depuis la fiche a sa carte de règle.
    await ruleCards.onRule(due('action.use', request.data), true);
    expect(messages).toHaveLength(2);
  });

  it('en manuel, usage annulé ou refusé : l’état reste, le bouton peut resservir', async () => {
    const { hooks } = usable(false);
    const button = await clickReminder();
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(hooks.size).toBe(0);
  });

  it('en auto, le socle joue seul la règle', async () => {
    ces.api.rules.mode.mockReturnValue('auto');
    usable();
    await clickReminder();
    expect(hero.useItem).toHaveBeenCalledOnce();
    expect(ces.api.rules.run).not.toHaveBeenCalled();
  });

  it('sans l’action, il retire l’état ; l’état parti, il est grisé', async () => {
    hero.statuses.add('unconscious');
    await regain.remind(turnEnd);
    await click(render());
    expect(ces.api.states.remove).toHaveBeenCalledWith(hero, 'unconscious', expect.anything());
    hero.statuses.clear();
    expect(render().querySelector('button')!.disabled).toBe(true);
  });
});

describe('une seule blessure par carte', () => {
  it('le second clic est arrêté, pendant puis après la création', async () => {
    const hooks = new Map<string, (...args: unknown[]) => unknown>();
    vi.stubGlobal('Hooks', { on: (name: string, cb: () => unknown) => hooks.set(name, cb) });
    injuryOnce.register();
    const items: object[] = [];
    const actor = { items } as never;
    const card = { id: 'blessure' };
    expect(injuryOnce.admit(card, actor)).toBe(true);
    expect(injuryOnce.admit(card, actor)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    const setFlag = vi.fn(async () => {});
    hooks.get('cosmere-rpg.applyInjury')!(card, actor, { setFlag });
    expect(setFlag).toHaveBeenCalledWith(ID, 'injuryEffect', 'blessure');
    items.push({ getFlag: () => 'blessure' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(injuryOnce.admit(card, actor)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(injuryOnce.admit({ id: 'autre' }, actor)).toBe(true);
  });
});

// @vitest-environment jsdom
// *Use a Skill* et *Gain Advantage* (#189) : la liste des compétences, puis l'avantage que le MJ accorde.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as skillActions from '../src/features/skill-actions';
import { registerRollSources } from '../src/roll-sources';
import { fakeRoll, type Roll } from './roll-doubles';

const MODULE = 'cosmere-advanced-cards';
const FOE = { uuid: 'Actor.foe', name: 'Foe' };

type Flags = Record<string, unknown>;
type Callback = (...args: unknown[]) => unknown;

let hooks: Map<string, Callback[]>;
let user: { id: string; isGM: boolean; targets: Set<unknown> };
let active: boolean;
let wait: ReturnType<typeof vi.fn>;
let actor: ReturnType<typeof fakeActor>;

const format = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => data[name]!);

const flagged = (flags: Flags) => ({
  getFlag: (scope: string, key: string) => flags[`${scope}.${key}`],
  setFlag: vi.fn(async (scope: string, key: string, value: unknown) => {
    flags[`${scope}.${key}`] = value;
  }),
});

const fakeActor = (type = 'character') => ({
  ...flagged({}),
  uuid: 'Actor.a',
  name: 'Kal',
  type,
  isOwner: true,
  statuses: new Set<string>(),
  system: {
    skills: {
      prc: { rank: 1, mod: { value: 3 } },
      ded: { rank: 0, mod: { value: -1 } },
      adh: { rank: 0, mod: { value: 2 } },
      ill: { rank: 2, mod: { value: 4 } },
    },
  },
  rollSkill: vi.fn(async (): Promise<unknown> => ({})),
});

let count = 0;
function message(flags: Flags = {}, more: object = {}) {
  return {
    ...flagged(flags),
    id: `m${++count}`,
    isAuthor: true,
    isContentVisible: true,
    actorSource: actor,
    itemSource: null,
    rolls: [] as unknown[],
    ...more,
  };
}

const actionCard = (id: string, activation = 'utility') =>
  message(
    {},
    {
      itemSource: {
        name: 'The action',
        type: 'action',
        system: { id, activation: { type: activation } },
      },
    },
  );

const testCard = (skill = 'ded', targets = [FOE]) =>
  message({
    [`${MODULE}.gainAdvantage`]: { actor: 'Actor.a', skill },
    'cosmere-rpg.message.targets': targets,
  });

const emit = (name: string, ...args: unknown[]) => hooks.get(name)?.forEach((run) => run(...args));
const flush = () => new Promise((done) => setTimeout(done));

function render(card: object): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = '<div class="chat-card"><div class="chat-card-tray"></div></div>';
  skillActions.onRenderCard(card as never, html);
  return html;
}

const buttonOf = (card: object) => render(card).querySelector('button');

async function click(card: object): Promise<void> {
  buttonOf(card)!.click();
  await flush();
}

const held = () => (actor.getFlag(MODULE, 'gainedAdvantages') as unknown[] | undefined) ?? [];

/** Un test du personnage, sans fenêtre. */
function roll(skill: string, options: object = {}): Roll {
  const made = fakeRoll({ advantageMode: 'none', ...options });
  const config = { data: { skill: { id: skill }, context: 'Skill' }, messageData: { speaker: {} } };
  emit('cosmere-rpg.preSkillRoll', made, undefined, config);
  made.evaluate();
  return made;
}

beforeEach(() => {
  hooks = new Map();
  user = { id: 'u', isGM: true, targets: new Set([{ actor: { uuid: FOE.uuid } }]) };
  active = true;
  actor = fakeActor();
  wait = vi.fn(async () => 'prc');
  vi.stubGlobal('game', {
    user,
    users: { activeGM: user },
    messages: { contents: [] },
    i18n: { format, localize: format },
    settings: { register: vi.fn(), get: () => active },
  });
  vi.stubGlobal('CONFIG', {
    COSMERE: {
      skills: {
        prc: { label: 'Perception' },
        ded: { label: 'Deduction' },
        adh: { label: 'Adhesion', hiddenUntilAcquired: true },
        ill: { label: 'Illumination', hiddenUntilAcquired: true },
      },
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: Callback) =>
      hooks.set(name, [...(hooks.get(name) ?? []), callback]),
    call: () => true,
  });
  vi.stubGlobal('foundry', { applications: { api: { DialogV2: { wait } } } });
  vi.stubGlobal('ChatMessage', { getSpeakerActor: () => actor });
  vi.stubGlobal('fromUuidSync', (uuid: string) => (uuid === actor.uuid ? actor : null));
  skillActions.register();
  registerRollSources();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('le choix de la compétence', () => {
  it('s’ouvre à l’usage, avec les compétences de la fiche, puis lance le test', async () => {
    const card = actionCard('use_a_skill');
    emit('createChatMessage', card, {}, 'u');
    await flush();
    const { buttons } = wait.mock.calls[0]![0] as { buttons: { label: string }[] };
    expect(buttons.map(({ label }) => label)).toEqual([
      'Deduction −1',
      'Illumination +4',
      'Perception +3',
    ]);
    expect(actor.rollSkill).toHaveBeenCalledWith('prc', { messageData: { flags: {} } });
    const button = buttonOf(card)!;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Skill rolled: Perception');
  });

  it('marque le test de Gain Advantage, forme à tirets comprise', async () => {
    emit('createChatMessage', actionCard('gain-advantage'), {}, 'u');
    await flush();
    expect(actor.rollSkill).toHaveBeenCalledWith('prc', {
      messageData: { flags: { [MODULE]: { gainAdvantage: { actor: 'Actor.a', skill: 'prc' } } } },
    });
  });

  it.each(['liste', 'fenêtre de jet'])('%s fermée : le bouton la rouvre', async (closed) => {
    if (closed === 'liste') wait.mockResolvedValueOnce(null);
    else actor.rollSkill.mockResolvedValueOnce(null);
    const card = actionCard('use_a_skill');
    emit('createChatMessage', card, {}, 'u');
    await flush();
    expect(buttonOf(card)!.disabled).toBe(false);
    await click(card);
    expect(wait).toHaveBeenCalledTimes(2);
    expect(buttonOf(card)!.disabled).toBe(true);
  });

  it('ne s’ouvre ni chez un autre, ni pour une autre action, ni sans le réglage', async () => {
    emit('createChatMessage', actionCard('use_a_skill'), {}, 'other');
    emit('createChatMessage', actionCard('brace'), {}, 'u');
    emit('createChatMessage', actionCard('use_a_skill', 'skill_test'), {}, 'u');
    active = false;
    emit('createChatMessage', actionCard('use_a_skill'), {}, 'u');
    await flush();
    expect(wait).not.toHaveBeenCalled();
  });

  it('n’ouvre pas deux listes pour une carte', async () => {
    wait.mockReturnValue(new Promise(() => {}));
    const card = actionCard('use_a_skill');
    emit('createChatMessage', card, {}, 'u');
    await click(card);
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it('laisse le bouton à l’auteur et au MJ', () => {
    const card = { ...actionCard('use_a_skill'), isAuthor: false };
    expect(buttonOf(card)).not.toBeNull();
    user.isGM = false;
    expect(buttonOf(card)).toBeNull();
  });
});

describe('l’avantage gagné', () => {
  it('s’accorde par le MJ, puis se retire', async () => {
    const card = testCard();
    expect(buttonOf(card)!.textContent).toContain('Advantage gained against Foe');
    await click(card);
    expect(held()).toHaveLength(1);
    expect(buttonOf(card)!.textContent).toContain('Withdraw');
    await click(card);
    expect(held()).toHaveLength(0);
    expect(buttonOf(card)!.textContent).toContain('Advantage gained against Foe');
  });

  it('a un bouton par cible, aucun sans cible', () => {
    const two = testCard('ded', [FOE, { uuid: 'Actor.b', name: 'B' }]);
    expect(render(two).querySelectorAll('button')).toHaveLength(2);
    expect(buttonOf(testCard('ded', []))).toBeNull();
  });

  it('se dit au joueur, sans bouton ; rien pour un adversaire', async () => {
    const card = testCard();
    await click(card);
    user.isGM = false;
    expect(buttonOf(card)).toBeNull();
    expect(render(card).textContent).toContain('Advantage against Foe on the next test');
    actor.type = 'adversary';
    expect(render(card).textContent).toBe('');
  });

  it('va au prochain test contre la cible avec une autre compétence, qui le dépense', async () => {
    const card = testCard('ded');
    await click(card);

    expect(roll('ded').options.cacSources).toBeUndefined();
    const targets = [...user.targets];
    user.targets.clear();
    expect(roll('prc').options.cacSources).toBeUndefined();
    targets.forEach((target) => user.targets.add(target));

    const made = roll('prc');
    expect(made.options.advantageMode).toBe('advantage');
    // Tant que le test n'est pas publié, rien n'est dépensé.
    expect(held()).toHaveLength(1);
    const published = message({}, { rolls: [made] });
    emit('createChatMessage', published, {}, 'other');
    await flush();
    expect(held()).toHaveLength(1);
    emit('createChatMessage', published, {}, 'u');
    await flush();
    expect(held()).toHaveLength(0);
    expect(render(published).textContent).toContain('Gain Advantage against Foe');
    const button = buttonOf(card)!;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('over');
  });

  it('est dépensé même annulé par un désavantage', async () => {
    await click(testCard('ded'));
    const made = roll('prc', { advantageMode: 'disadvantage' });
    expect(made.options.advantageMode).toBe('none');
    emit('createChatMessage', message({}, { rolls: [made] }), {}, 'u');
    await flush();
    expect(held()).toHaveLength(0);
  });

  it('disparaît à la fin de la rencontre', async () => {
    await click(testCard());
    emit('deleteCombat', { combatants: [{ actor }, { actor: null }] });
    await flush();
    expect(held()).toHaveLength(0);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import { wrapCardRendering } from '../src/card-rendering';
import * as zeroHealth from '../src/features/zero-health';
import { cesDouble, type CesDouble } from './ces-double';

const MODULE = 'cosmere-advanced-cards';

class ActorStub {
  id = 'pj';
  isToken = false;
  token: { id: string } | null = null;
  uuid = 'Actor.pj';
  name = 'Kal <b>';
  type = 'character';
  isOwner = true;
  statuses = new Set<string>();
  flags: Record<string, unknown> = {};
  system = {
    resources: { hea: { value: 5 } },
    immunities: { condition: {} as Record<string, boolean> },
  };
  testUserPermission = (user: { id: string }) => user.id !== 'other';
  getFlag = (_: string, key: string) => this.flags[key];
  setFlag = vi.fn(async (_: string, key: string, value: unknown) => {
    this.flags[key] = value;
  });
  unsetFlag = vi.fn(async (_: string, key: string) => {
    delete this.flags[key];
  });
  toggleStatusEffect = vi.fn(async (id: string, options?: { active?: boolean }) => {
    if (options?.active === false) this.statuses.delete(id);
    else this.statuses.add(id);
  });
  rollInjury = vi.fn(async () => {});

  /** Comme `Actor#update` chez qui fait la modification, puis sur les autres clients. */
  async setHealth(value: number, userId = 'me') {
    const options = {};
    if (userId === 'me') fire('preUpdateActor', this, {}, options);
    this.system.resources.hea.value = value;
    fire('updateActor', this, {}, options, userId);
    await settle();
  }

  /** Comme `applyDamage` du système : la santé, puis son hook. */
  async damage(calculated: number) {
    const before = this.system.resources.hea.value;
    const value = Math.max(0, before - calculated);
    if (value !== before) await this.setHealth(value);
    fire('cosmere-rpg.applyDamage', this, { calculated, dealt: before - value });
    await settle();
  }
}

interface Created {
  content: string;
  whisper: string[];
  flags: Record<string, Record<string, unknown>>;
}

let hooks: Record<string, ((...args: unknown[]) => unknown)[]>;
let enabled: boolean;
let actor: ActorStub;
let created: Created[];
let messages: ReturnType<typeof toMessage>[];
let updateMessage: ReturnType<typeof vi.fn>;
let veto: boolean;
let user: { id: string; isGM: boolean };
let ces: CesDouble;
let combats: { combatants: CombatantStub[] }[];

interface CombatantStub {
  actor: { uuid: string };
  defeated: boolean;
  update: ReturnType<typeof vi.fn>;
}

/** Deux combattants liés, comme le boss d'Advanced Encounters : marquer l'un marque l'autre. */
function linkedCombatants(uuid: string): CombatantStub[] {
  const pair: CombatantStub[] = [0, 1].map(() => ({
    actor: { uuid },
    defeated: false,
    update: vi.fn(async () => {
      for (const combatant of pair) combatant.defeated = true;
    }),
  }));
  return pair;
}

const fire = (name: string, ...args: unknown[]) => hooks[name]?.forEach((h) => h(...args));
const settle = () => new Promise((resolve) => setTimeout(resolve));

function toMessage(data: Created, index: number) {
  return {
    id: `msg${index}`,
    isContentVisible: true,
    getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
    data,
  };
}

beforeEach(() => {
  hooks = {};
  enabled = true;
  veto = false;
  actor = new ActorStub();
  user = { id: 'me', isGM: false };
  combats = [];
  ces = cesDouble();
  // Comme la règle du socle : ce qui manque, sauf immunité.
  ces.api.rules.run.mockImplementation(async () => {
    for (const status of ['unconscious', 'prone']) {
      if (!actor.system.immunities.condition[status]) actor.statuses.add(status);
    }
    return {};
  });
  created = [];
  messages = [];
  updateMessage = vi.fn();
  let ids = 0;
  const translate = (key: string, data: Record<string, string> = {}) =>
    Object.entries(data).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, value),
      (en as Record<string, string>)[key] ?? `?${key}`,
    );
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) =>
      (hooks[name] ??= []).push(callback),
    call: () => !veto,
  });
  vi.stubGlobal('game', {
    settings: { register: vi.fn(), get: () => enabled },
    i18n: { localize: translate, format: translate },
    user,
    modules: ces.modules,
    users: Object.assign([{ id: 'me' }, { id: 'gm', isGM: true }, { id: 'other' }], {
      activeGM: { id: 'gm' } as object | null,
    }),
    messages: { contents: messages, get: (id: string) => messages.find((m) => m.id === id) },
    combats,
  });
  vi.stubGlobal('ui', { chat: { updateMessage } });
  vi.stubGlobal('CONFIG', { specialStatusEffects: { DEFEATED: 'dead' } });
  vi.stubGlobal('foundry', { utils: { randomID: () => `id${++ids}` } });
  vi.stubGlobal('fromUuidSync', () => actor);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: vi.fn(async (data: Created) => {
      created.push(data);
      messages.push(toMessage(data, created.length - 1));
    }),
  });
  zeroHealth.register();
});

afterEach(async () => {
  // Les cartes à redessiner attendent une minuterie.
  await new Promise((resolve) => setTimeout(resolve, 110));
  vi.unstubAllGlobals();
});

/** La carte telle que le journal la dessine. */
function render(index = 0): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = `<div class="message-content">${messages[index]!.data.content}</div>`;
  zeroHealth.onRenderCard(messages[index] as unknown as ChatMessage, html);
  return html;
}
const button = (html: HTMLElement, name: string) =>
  html.querySelector<HTMLButtonElement>(`button.cac-${name}`);
async function click(html: HTMLElement, name: string) {
  button(html, name)!.click();
  await settle();
}

describe('chute à 0', () => {
  it('poste une carte par passage, pour les propriétaires', async () => {
    await actor.setHealth(0);
    await actor.setHealth(0);
    expect(created).toHaveLength(1);
    expect(created[0]!.whisper).toEqual(['me', 'gm']);
    expect(render().textContent).toContain('Kal <b> drops to 0 health.');
    expect(render().querySelector('b')).toBeNull();
  });

  it('ne fait rien chez les autres clients, pour un autre type d’acteur ou au-dessus de 0', async () => {
    await actor.setHealth(0, 'other');
    actor.system.resources.hea.value = 5;
    actor.type = 'vehicle';
    await actor.setHealth(0);
    actor.type = 'character';
    actor.system.resources.hea.value = 5;
    await actor.setHealth(2);
    expect(created).toHaveLength(0);
  });

  it('ne double pas la carte quand des dégâts causent la chute', async () => {
    await actor.damage(8);
    expect(created).toHaveLength(1);
    expect(button(render(), 'unconscious')).not.toBeNull();
  });

  it('propose le seul jet de blessure pour un dégât reçu à 0', async () => {
    await actor.damage(5);
    await actor.damage(3);
    expect(created).toHaveLength(2);
    const card = render(1);
    expect(card.textContent).toContain('takes damage');
    expect(button(card, 'unconscious')).toBeNull();
    expect(button(card, 'injury')!.disabled).toBe(false);
  });

  it('ne compte ni un soin ni un dégât absorbé à 0', async () => {
    await actor.damage(5);
    await actor.damage(0);
    fire('cosmere-rpg.applyDamage', actor, { calculated: -2, dealt: 0 });
    await settle();
    expect(created).toHaveLength(1);
  });

  it('ne poste rien, réglage désactivé', async () => {
    enabled = false;
    await actor.damage(5);
    await actor.damage(3);
    expect(created).toHaveLength(0);
  });
});

describe('boutons', () => {
  beforeEach(async () => {
    await actor.setHealth(0);
  });

  it('pose Unconscious et Prone', async () => {
    await click(render(), 'unconscious');
    expect(ces.api.rules.run).toHaveBeenCalledExactlyOnceWith({
      rule: 'health.zero',
      actor: 'Actor.pj',
      data: {},
    });
    const card = render();
    expect(button(card, 'unconscious')!.disabled).toBe(true);
    expect(card.textContent).toContain('Already Unconscious.');
    expect(card.textContent).toContain('Already Prone.');
  });

  it('ne double pas un état posé à la main et respecte une immunité', async () => {
    actor.statuses.add('prone');
    expect(render().textContent).toContain('Already Prone.');
    actor.system.immunities.condition.unconscious = true;
    const card = render();
    expect(card.textContent).toContain('Immune to Unconscious.');
    expect(button(card, 'unconscious')!.disabled).toBe(true);
  });

  it('la règle n’a rien posé : le bouton resservira', async () => {
    ces.api.rules.run.mockResolvedValue(null);
    const card = render();
    await click(card, 'unconscious');
    expect(ces.api.states.apply).not.toHaveBeenCalled();
    expect(button(card, 'unconscious')!.disabled).toBe(false);
  });

  it('ne lance la blessure qu’une fois par carte, même depuis un second affichage', async () => {
    const first = render();
    const second = render();
    await click(first, 'injury');
    await click(second, 'injury');
    expect(actor.rollInjury).toHaveBeenCalledTimes(1);
    expect(button(render(), 'injury')!.disabled).toBe(true);
    expect(button(render(), 'injury')!.textContent).toContain('Injury rolled');
  });

  describe('jet de blessure de Shardblade', () => {
    const withHandbook = () => {
      (game as unknown as { modules: Map<string, unknown> }).modules = new Map<string, unknown>([
        ['cosmere-rpg-stormlight-handbook', { active: true }],
        ['cosmere-enhanced-system', { api: ces.api }],
      ]);
    };

    it('n’est proposé qu’avec le Handbook', () => {
      expect(button(render(), 'injury-shardblade')).toBeNull();
      withHandbook();
      expect(button(render(), 'injury-shardblade')).not.toBeNull();
    });

    it('sans table, le dit et rend le bouton ; le jet du système n’est pas lancé', async () => {
      withHandbook();
      const warn = vi.fn();
      vi.stubGlobal('ui', { notifications: { warn } });
      vi.stubGlobal('fromUuid', async () => null);
      vi.stubGlobal('CONFIG', { COSMERE: { injury: { durationTable: 'table' } } });
      await click(render(), 'injury-shardblade');
      expect(warn).toHaveBeenCalled();
      expect(actor.rollInjury).not.toHaveBeenCalled();
      expect(button(render(), 'injury-shardblade')!.disabled).toBe(false);
    });

    it('un jet fait grise les deux boutons', async () => {
      withHandbook();
      const first = render();
      await click(first, 'injury');
      const card = render();
      expect(button(card, 'injury')!.disabled).toBe(true);
      expect(button(card, 'injury-shardblade')!.disabled).toBe(true);
    });
  });

  it('rend le jet de nouveau possible s’il échoue', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    actor.rollInjury.mockRejectedValueOnce(new Error('table absente'));
    await click(render(), 'injury');
    expect(button(render(), 'injury')!.disabled).toBe(false);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('respecte le veto du système sur les cartes', async () => {
    veto = true;
    await click(render(), 'injury');
    expect(actor.rollInjury).not.toHaveBeenCalled();
  });

  it('garde la carte, désactivée, au-dessus de 0 et après une chute plus récente', async () => {
    await actor.setHealth(3);
    expect(button(render(), 'unconscious')!.disabled).toBe(true);
    expect(button(render(), 'injury')!.disabled).toBe(true);
    await actor.setHealth(0);
    expect(button(render(0), 'injury')!.disabled).toBe(true);
    expect(button(render(1), 'injury')!.disabled).toBe(false);
  });

  it('ne fait rien au clic d’un affichage devenu ancien', async () => {
    const stale = render();
    await actor.setHealth(3);
    await click(stale, 'unconscious');
    await click(stale, 'injury');
    expect(ces.api.rules.run).not.toHaveBeenCalled();
    expect(actor.rollInjury).not.toHaveBeenCalled();
  });

  it('n’ajoute aucun bouton pour qui ne possède pas le personnage', () => {
    actor.isOwner = false;
    expect(render().querySelector('button')).toBeNull();
  });

  it('est redessinée quand le personnage ou ses états changent', async () => {
    fire('createActiveEffect', {});
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(updateMessage).toHaveBeenCalledWith(messages[0]);
  });

  it('une carte invisible à ce client n’est pas redessinée : elle paraîtrait dans son journal', async () => {
    Object.assign(messages[0]!, { visible: false });
    fire('createActiveEffect', {});
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(updateMessage).not.toHaveBeenCalled();
  });

  it('passe par l’enveloppe des cartes', async () => {
    class Message {
      id = 'msg0';
      isContentVisible = true;
      getFlag = messages[0]!.getFlag;
      async renderHTML() {
        const html = document.createElement('li');
        html.innerHTML = created[0]!.content;
        return html;
      }
    }
    wrapCardRendering(Message, { zeroHealth });
    const html = await new Message().renderHTML();
    expect(html.querySelectorAll(`button`)).toHaveLength(2);
    expect(created[0]!.flags[MODULE]).toBeDefined();
  });
});

it('retour au-dessus de 0 : sa carte vient de la règle du socle', async () => {
  await actor.setHealth(0);
  actor.statuses.add('unconscious');
  await actor.setHealth(3);
  expect(created).toHaveLength(1);
});

describe('PNJ', () => {
  /** Le message tel que le système le crée, passé au hook de préparation. */
  function preCreate(speaker: object, flags: object) {
    const message = { speaker, flags, updateSource: vi.fn() };
    fire('preCreateChatMessage', message);
    return message.updateSource;
  }
  const injury = { 'cosmere-rpg': { message: { type: 'injury' } } };
  const restricted = {
    whisper: ['gm'],
    blind: false,
    sound: null,
    [`flags.${MODULE}.gmOnly`]: true,
  };

  beforeEach(async () => {
    user.isGM = true;
    actor.type = 'adversary';
    await actor.setHealth(0);
  });

  it('poste une carte pour le MJ seul, masquée aux autres, auteur compris', () => {
    expect(created[0]!.whisper).toEqual(['gm']);
    expect(created[0]!.flags[MODULE]!.gmOnly).toBe(true);
    expect(render().style.display).toBe('');
    expect(render().querySelectorAll('button')).toHaveLength(3);
    user.isGM = false;
    expect(render().style.display).toBe('none');
    expect(render().querySelector('button')).toBeNull();
  });

  it('rend le message invisible à qui n’est pas MJ : ni journal ni pastille', () => {
    class Base {
      flags: Record<string, unknown> = {};
      getFlag = (_: string, key: string) => this.flags[key];
      get visible() {
        return true;
      }
    }
    class Message extends Base {}
    vi.stubGlobal('CONFIG', { ChatMessage: { documentClass: Message } });
    fire('setup');
    const message = new Message();
    message.flags.gmOnly = true;
    user.isGM = false;
    expect(message.visible).toBe(false);
    expect(new Message().visible).toBe(true);
    user.isGM = true;
    expect(message.visible).toBe(true);
  });

  it('propose à nouveau le jet pour un dégât reçu à 0, sans « Vaincu »', async () => {
    await actor.damage(3);
    expect(created[1]!.whisper).toEqual(['gm']);
    expect(button(render(1), 'defeated')).toBeNull();
    expect(button(render(1), 'injury')).not.toBeNull();
  });

  it('ne pose que l’icône hors combat', async () => {
    await click(render(), 'defeated');
    expect(actor.toggleStatusEffect.mock.calls).toEqual([['dead', { active: true }]]);
    expect(button(render(), 'defeated')!.disabled).toBe(true);
    expect(render().textContent).toContain('Already Defeated.');
  });

  it('marque ses combattants, liés compris, et eux seuls', async () => {
    const pair = linkedCombatants(actor.uuid);
    const other = linkedCombatants('Actor.autre');
    combats.push({ combatants: [...pair, ...other] });
    await click(render(), 'defeated');
    expect(pair.map((c) => c.defeated)).toEqual([true, true]);
    expect(pair[0]!.update).toHaveBeenCalledWith({ defeated: true });
    expect(pair[1]!.update).not.toHaveBeenCalled();
    expect(other[0]!.update).not.toHaveBeenCalled();
  });

  it('reste proposé tant que le combattant n’est pas marqué', () => {
    actor.statuses.add('dead');
    combats.push({ combatants: linkedCombatants(actor.uuid) });
    expect(button(render(), 'defeated')!.disabled).toBe(false);
  });

  it('restreint au MJ le jet de blessure lancé depuis la carte, et lui seul', async () => {
    let fromCard!: ReturnType<typeof preCreate>;
    let fromOther!: ReturnType<typeof preCreate>;
    actor.rollInjury.mockImplementationOnce(async () => {
      fromOther = preCreate({ actor: 'autre' }, injury);
      fromCard = preCreate({ actor: 'pj' }, injury);
    });
    await click(render(), 'injury');
    expect(fromCard).toHaveBeenCalledWith(restricted);
    expect(fromOther).not.toHaveBeenCalled();
    // Lancé depuis la fiche, le jet reste comme le système le fait.
    expect(preCreate({ actor: 'pj' }, injury)).not.toHaveBeenCalled();
  });

  it('distingue deux jetons non liés du même modèle', async () => {
    actor.isToken = true;
    actor.token = { id: 'jeton1' };
    let twin!: ReturnType<typeof preCreate>;
    let own!: ReturnType<typeof preCreate>;
    actor.rollInjury.mockImplementationOnce(async () => {
      twin = preCreate({ actor: 'pj', token: 'jeton2' }, injury);
      own = preCreate({ actor: 'pj', token: 'jeton1' }, injury);
    });
    await click(render(), 'injury');
    expect(twin).not.toHaveBeenCalled();
    expect(own).toHaveBeenCalledWith(restricted);
  });

  it('garde au MJ l’effet que le socle tire pour une blessure restreinte', () => {
    const table = { core: { RollTable: 'VZKozajxpYEmjeL5' } };
    const create = (whisper: string[], flags: object = table) => {
      const message = { speaker: {}, flags, whisper, updateSource: vi.fn() };
      fire('preCreateChatMessage', message);
      return message.updateSource;
    };
    expect(create(['gm'])).toHaveBeenCalledWith(restricted);
    // La blessure d'un personnage, visible de son joueur ou de tous, et une autre table.
    expect(create(['gm', 'me'])).not.toHaveBeenCalled();
    expect(create([])).not.toHaveBeenCalled();
    expect(create(['gm'], { core: { RollTable: 'autre' } })).not.toHaveBeenCalled();
  });
});

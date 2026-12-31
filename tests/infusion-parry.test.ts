// @vitest-environment jsdom
// *Tension Parry* (#169) : qui peut protéger qui et quand, ce que le bouton demande et paie, et la défense de la carte.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import { drawParry, noteDamage, onParried, PARRIED_FLAG } from '../src/features/infusions/parry';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';
const HARDEN = 'Actor.hero.Item.harden';

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

let ces: CesDouble;
let user: { id: string; isGM: boolean };
let users: { id: string; isGM: boolean }[] & { activeGM?: object | null };
let actors: Map<string, ReturnType<typeof actor>>;
let posted: { content: string; whisper: string[] }[];
let messages: ReturnType<typeof attack>[];
let dialog: ReturnType<typeof vi.fn>;
let hero: ReturnType<typeof actor>;
let ally: ReturnType<typeof actor>;
let foe: ReturnType<typeof actor>;

function actor(id: string, name: string, type: string, owner: string, x: number) {
  const flags: Record<string, Record<string, unknown>> = {};
  const token = {
    uuid: `Token.${id}`,
    x,
    y: 0,
    disposition: type === 'adversary' ? -1 : 1,
  };
  const self = {
    id,
    uuid: `Actor.${id}`,
    name,
    type,
    items: [] as object[],
    statuses: new Set<string>(),
    system: {
      resources: { inv: { value: 3, max: 5 } },
      defenses: { phy: { value: 14 } },
    },
    get isOwner() {
      return user.isGM || owner === user.id;
    },
    testUserPermission: ({ id: one }: { id: string }) => owner === one,
    getActiveTokens: () => [token],
    getFlag: (_: string, key: string) =>
      key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], flags),
    update: vi.fn(async (changes: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(changes)) {
        if (path === 'system.resources.inv.value')
          self.system.resources.inv.value = value as number;
        else (flags[PARRIED_FLAG] ??= {})[path.split('.').at(-1)!] = value;
      }
    }),
  };
  ces.tokens.set(token.uuid, { ...token, actor: self } as never);
  return self;
}

let count = 0;
function attack(targets: string[], total = 15) {
  const flags: Record<string, unknown> = {};
  const aimed = {
    targets: targets.map((uuid) => ({
      uuid,
      name: actors.get(uuid)!.name,
      def: { phy: 14, cog: 10, spi: 10 },
    })),
  };
  return {
    id: `msg${count++}`,
    isContentVisible: true,
    hasSkillTest: true,
    hasDamage: true,
    damageRolls: [{ options: { damageType: 'keen' } }],
    d20Rolls: [{ total }],
    itemSource: null,
    actorSource: foe,
    aimed,
    canUserModify: () => user.isGM,
    getFlag: (scope: string, key: string) =>
      scope === 'cosmere-rpg'
        ? key === 'message.targets'
          ? aimed.targets
          : undefined
        : flags[key],
    setFlag: vi.fn(async (_: string, key: string, value: unknown) => {
      flags[key] = value;
    }),
    update: vi.fn(async (changes: { flags: Record<string, Record<string, unknown>> }) => {
      Object.assign(aimed, changes.flags['cosmere-rpg']!.message);
      Object.assign(flags, changes.flags[ID]);
    }),
  };
}

beforeEach(() => {
  ces = cesDouble();
  posted = [];
  user = { id: 'me', isGM: false };
  users = Object.assign(
    [
      { id: 'me', isGM: false },
      { id: 'gm', isGM: true },
    ],
    { activeGM: { isSelf: false } },
  );
  hero = actor('hero', 'Kaladin', 'character', 'me', 0);
  ally = actor('ally', 'Shallan', 'character', 'friend', 1);
  foe = actor('foe', 'Garde', 'adversary', 'gm', 2);
  actors = new Map([hero, ally, foe].map((one) => [one.uuid, one]));
  hero.items.push(
    { type: 'talent', name: 'Tension Parry', system: { id: 'tension-parry' } },
    { type: 'action', uuid: 'Actor.hero.Item.rigid', system: { id: 'rigid' } },
    { type: 'action', uuid: HARDEN, system: { id: 'harden' } },
  );
  ces.api.catalog.find.mockImplementation(((item: { system: { id: string } }) => {
    const into = { rigid: ['character'], harden: ['self', 'character'] }[item.system.id];
    return into ? { infuses: { surge: 'tsn', into } } : null;
  }) as never);
  // Le socle pose le bonus sur la cible.
  ces.api.infusions.infuse.mockImplementation((async (_: unknown, { into }: { into: string }) => {
    (into === 'self' ? hero : actors.get(into)!).system.defenses.phy.value += 2;
    return { ok: true, change: {} };
  }) as never);
  dialog = vi.fn(async () => 2);
  messages = [];
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    modules: ces.modules,
    users,
    messages: {
      get contents() {
        return messages;
      },
    },
  });
  vi.stubGlobal('canvas', { tokens: { placeables: [hero, ally, foe].map((a) => ({ actor: a })) } });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('foundry', { applications: { api: { DialogV2: { wait: dialog } } } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => actors.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: { content: string; whisper: string[] }) => void posted.push(data),
  });
  messages.push(attack([ally.uuid]));
});

afterEach(() => vi.unstubAllGlobals());

function buttons(index = 0): HTMLButtonElement[] {
  const html = document.createElement('li');
  html.innerHTML = '<div class="chat-card"><div class="chat-card-tray"></div></div>';
  drawParry(messages[index] as never, html);
  return [...html.querySelectorAll('button')];
}
const labels = (index = 0) => buttons(index).map(({ textContent }) => textContent!.trim());
async function click(): Promise<void> {
  buttons()[0]!.click();
  await vi.waitFor(() => new Promise((resolve) => setTimeout(resolve)));
}

describe('le bouton', () => {
  it('pour qui a le talent, que l’attaque touche ou non ; nommé chez le MJ', () => {
    expect(labels()).toEqual(['Tension Parry: protect Shallan']);
    messages = [attack([ally.uuid], 3)];
    expect(labels()).toHaveLength(1);
    user = { id: 'gm', isGM: true };
    expect(labels()).toEqual(['Tension Parry (Kaladin): protect Shallan']);
    user = { id: 'friend', isGM: false };
    expect(labels()).toEqual([]);
  });

  it('sans le talent, l’action, l’investiture, ou à terre : rien', () => {
    hero.system.resources.inv.value = 0;
    expect(labels()).toEqual([]);
    hero.system.resources.inv.value = 3;
    hero.statuses.add('unconscious');
    expect(labels()).toEqual([]);
    hero.statuses.clear();
    hero.items.pop();
    expect(labels()).toEqual([]);
    hero.items.shift();
    expect(labels()).toEqual([]);
  });

  it('soi, ou un allié à portée ; jamais un ennemi', () => {
    messages = [attack([hero.uuid, foe.uuid])];
    expect(labels()).toEqual(['Tension Parry: protect Kaladin']);
    messages = [attack([ally.uuid])];
    ces.tokens.set('Token.ally', { ...ces.tokens.get('Token.ally')!, x: 9 } as never);
    expect(labels()).toEqual([]);
    ally.getActiveTokens = () => [];
    expect(labels()).toHaveLength(1);
  });

  it('disparaît une fois les dégâts infligés, ou une autre attaque arrivée', async () => {
    user = { id: 'gm', isGM: true };
    await noteDamage(messages[0] as never, ally.uuid);
    expect(labels()).toEqual([]);
    messages = [attack([ally.uuid]), attack([ally.uuid])];
    expect(labels(0)).toEqual([]);
    expect(labels(1)).toHaveLength(1);
  });

  it('les dégâts ne se notent pas quand personne ne peut protéger', async () => {
    user = { id: 'gm', isGM: true };
    hero.items.length = 0;
    await noteDamage(messages[0] as never, ally.uuid);
    expect(messages[0]!.setFlag).not.toHaveBeenCalled();
  });
});

describe('protéger', () => {
  it('pose, paie, et ne se propose plus', async () => {
    await click();
    expect(ces.api.infusions.infuse).toHaveBeenCalledWith(hero, {
      surge: 'tsn',
      points: 2,
      into: ally.uuid,
      origin: HARDEN,
    });
    expect(hero.system.resources.inv.value).toBe(1);
    expect(posted[0]!.content).toContain('Physical defense 16');
    expect(posted[0]!.whisper).toEqual([]);
    expect(labels()).toEqual([]);
  });

  it('sur soi : un point, sans infusion à points', async () => {
    messages = [attack([hero.uuid])];
    await click();
    expect(ces.api.infusions.infuse).not.toHaveBeenCalled();
    dialog.mockResolvedValue(1);
    await click();
    expect(ces.api.infusions.infuse).toHaveBeenCalledWith(
      hero,
      expect.objectContaining({ into: 'self', points: 1 }),
    );
  });

  it('l’action améliorée d’un talent l’emporte', async () => {
    const effects = (value: string) => [{ changes: [{ key: 'system.defenses.phy.bonus', value }] }];
    Object.assign(hero.items[2]!, { effects: effects('2') });
    hero.items.push({
      type: 'talent',
      name: 'Atelier',
      system: { id: 'atelier' },
      items: [{ type: 'action', uuid: 'better', system: { id: 'harden' }, effects: effects('4') }],
    });
    await click();
    expect(ces.api.infusions.infuse).toHaveBeenCalledWith(
      hero,
      expect.objectContaining({ origin: 'better' }),
    );
  });

  it('fenêtre fermée, pose refusée ou dégâts tombés entre-temps : rien de dépensé', async () => {
    dialog.mockResolvedValue('cancel');
    await click();
    dialog.mockResolvedValue(1);
    ces.api.infusions.infuse.mockResolvedValueOnce({ ok: false, refused: 'noGM' } as never);
    await click();
    dialog.mockImplementation(async () => {
      await messages[0]!.setFlag(ID, 'parryDamaged', [ally.uuid]);
      return 1;
    });
    await click();
    expect(ces.api.infusions.infuse).toHaveBeenCalledTimes(1);
    expect(hero.system.resources.inv.value).toBe(3);
    expect(posted).toEqual([]);
  });
});

describe('la défense de la carte', () => {
  const changes = () => ({
    flags: { [ID]: { [PARRIED_FLAG]: { [messages[0]!.id]: [ally.uuid] } } },
  });

  it('relevée par le MJ actif seul, une fois : une attaque qui touchait de 1 ne touche plus', async () => {
    ally.system.defenses.phy.value = 16;
    await onParried(changes(), 'me');
    expect(messages[0]!.update).not.toHaveBeenCalled();
    user = { id: 'gm', isGM: true };
    users.activeGM = { isSelf: true };
    await onParried(changes(), 'me');
    await onParried(changes(), 'me');
    expect(messages[0]!.update).toHaveBeenCalledTimes(1);
    expect(messages[0]!.aimed.targets[0]!.def).toEqual({ phy: 16, cog: 10, spi: 10 });
  });
});

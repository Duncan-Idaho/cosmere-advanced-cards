// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import { cesDouble } from './ces-double';
import * as reactions from '../src/features/stance-reactions';
import { reactionFor } from '../src/features/stance-reactions/attack';

const ID = 'cosmere-advanced-cards';
const AE = 'cosmere-advanced-encounters';

let settings: Map<string, boolean>;
let actors: Map<string, { uuid: string }>;
let encounters: boolean;
let useReaction: ReturnType<typeof vi.fn>;
let combatants: Map<string, ReturnType<typeof combatant>[]>;
let warn: ReturnType<typeof vi.fn>;
let setTarget: ReturnType<typeof vi.fn>;
let toMessage: ReturnType<typeof vi.fn>;
let hooks: Map<string, (...args: unknown[]) => void>;
let updateMessage: ReturnType<typeof vi.fn>;
let messages: unknown[];
let veto: boolean;

function actor(name: string, mode?: string, { owner = true, cog = 12, foc = 3 } = {}) {
  const items = [{ name: 'Reactive Strike', type: 'action', system: { id: 'reactive_strike' } }];
  const made = {
    uuid: `Actor.${name}`,
    name,
    isOwner: owner,
    stance: mode,
    system: { defenses: { cog: { value: cog } }, resources: { foc: { value: foc } } },
    items,
    useItem: vi.fn(async () => {}),
    rollSkill: vi.fn(async (): Promise<unknown> => ({})),
    update: vi.fn(async () => {}),
  };
  actors.set(made.uuid, made);
  return made;
}

function combatant(remaining?: number) {
  return {
    remaining: remaining ?? null,
  };
}

function card({
  total = 10,
  targets = [] as { actor: ReturnType<typeof actor>; phy?: number }[],
  reach = 'melee' as string | null,
  damageType = 'keen',
  damage = true,
  isAuthor = false,
  visible = true,
  flags = {} as Record<string, unknown>,
} = {}) {
  return {
    isContentVisible: visible,
    isAuthor,
    speaker: { scene: 'scene', token: 'brute' },
    actorSource: (actors.get('Actor.Brute') ??
      actor('Brute', undefined, { owner: false })) as ReturnType<typeof actor>,
    itemSource: { system: {}, parent: reach ? { system: { attack: { type: reach } } } : null },
    hasSkillTest: true,
    hasDamage: damage,
    d20Rolls: [{ total }],
    damageRolls: [{ options: { damageType } }],
    getFlag: (scope: string, key: string) =>
      scope === ID
        ? flags[key]
        : targets.map(({ actor, phy = 14 }) => ({
            uuid: actor.uuid,
            name: actor.name,
            def: { phy },
          })),
    setFlag: vi.fn(async () => {}),
  };
}

function render(message: ReturnType<typeof card>): HTMLButtonElement[] {
  const html = document.createElement('li');
  html.innerHTML = '<div class="chat-card"><section class="chat-card-tray"></section></div>';
  if (reactions.isActive()) reactions.onRenderCard(message as never, html);
  return [...html.querySelectorAll<HTMLButtonElement>('button.cac-reaction')];
}

const labels = (message: ReturnType<typeof card>) =>
  render(message).map((button) => button.textContent!.trim());

const click = async (button: HTMLButtonElement) => {
  button.click();
  await new Promise((resolve) => setTimeout(resolve));
};

beforeEach(() => {
  settings = new Map([['stances', true]]);
  actors = new Map();
  combatants = new Map();
  encounters = false;
  useReaction = vi.fn(async () => true);
  veto = false;
  messages = [];
  hooks = new Map();
  warn = vi.fn();
  setTarget = vi.fn();
  toMessage = vi.fn(async () => {});
  updateMessage = vi.fn();
  vi.stubGlobal('game', {
    settings: {
      register: (_: string, key: string, data: { default: boolean }) =>
        settings.set(key, settings.get(key) ?? data.default),
      get: (_: string, key: string) => settings.get(key),
    },
    i18n: {
      localize: (key: string) => key.replace(`${ID}.stanceReactions.`, ''),
      format: (key: string, data: { name: string }) =>
        `${key.replace(`${ID}.stanceReactions.`, '')} ${data.name}`,
    },
    modules: {
      get: (id: string) =>
        cesDouble().modules.get(id) ?? {
          active: encounters,
          api: {
            getRemainingReactions: (c: { remaining: number | null }) => c.remaining,
            useReaction,
          },
        },
    },
    combat: {
      started: true,
      getCombatantsByActor: (a: { uuid: string }) => combatants.get(a.uuid) ?? [],
    },
    messages: {
      get contents() {
        return messages;
      },
    },
  });
  vi.stubGlobal('ui', { notifications: { warn }, chat: { updateMessage } });
  vi.stubGlobal('canvas', { scene: { id: 'scene' }, tokens: { get: () => ({ setTarget }) } });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => void) => hooks.set(name, callback),
    call: () => !veto,
  });
  vi.stubGlobal('fromUuidSync', (uuid: string) => actors.get(uuid) ?? null);
  vi.stubGlobal(
    'Roll',
    class {
      total = 2;
      evaluate = async () => this;
      toMessage = toMessage;
    },
  );
  vi.stubGlobal('ChatMessage', { getSpeaker: () => ({}) });
  reactions.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('réaction ouverte par une attaque', () => {
  it.each([
    ['ironstance', 13, 'melee', { stance: 'ironstance' }],
    ['ironstance', 13, 'ranged', { stance: 'ironstance' }],
    ['ironstance', 14, 'melee', null],
    ['vinestance', 14, 'melee', { stance: 'vinestance', grazedOnly: false, meleeUnknown: false }],
    ['vinestance', 13, 'melee', { stance: 'vinestance', grazedOnly: true, meleeUnknown: false }],
    ['vinestance', 14, null, { stance: 'vinestance', grazedOnly: false, meleeUnknown: true }],
    ['vinestance', 14, 'ranged', null],
    ['flamestance', 13, 'melee', null],
    [null, 13, 'melee', null],
  ] as const)('%s, total %i, %s', (stance, total, reach, expected) => {
    expect(reactionFor(stance, { total, reach }, 14)).toEqual(expected);
  });
});

describe('boutons sur la carte d’attaque', () => {
  it('inscrit son réglage, traduit', () => {
    expect(features.stanceReactions).toBe(reactions);
    expect(settings.get('stanceReactions')).toBe(true);
    const keys = Object.keys(en).filter((key) => key.includes('stanceReactions'));
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) expect((fr as Record<string, string>)[key]).toBeTruthy();
  });

  it('un bouton par cible concernée, avant la section des cibles', () => {
    const targets = [
      { actor: actor('Fer', 'ironstance') },
      { actor: actor('Liane', 'vinestance') },
      { actor: actor('Libre') },
      { actor: actor('Paré', 'ironstance'), phy: 5 },
    ];
    expect(labels(card({ targets }))).toEqual(['iron Fer', 'vineGrazed Liane']);
  });

  it('seulement pour qui possède la cible', () => {
    const targets = [
      { actor: actor('Mien', 'ironstance') },
      { actor: actor('Autre', 'ironstance', { owner: false }) },
    ];
    expect(labels(card({ targets }))).toEqual(['iron Mien']);
  });

  it('dit « corps à corps » quand la carte ne le dit pas', () => {
    const targets = [{ actor: actor('Liane', 'vinestance') }];
    const [button] = render(card({ targets, total: 20, reach: null }));
    expect(button!.textContent!.trim()).toBe('vine Liane');
    expect(button!.dataset.tooltip).toBe('tooltip.vine tooltip.melee');
  });

  it.each([
    ['pas de dégâts', { damage: false }],
    ['un soin', { damageType: 'heal' }],
    ['carte cachée', { visible: false }],
  ])('aucun bouton : %s', (_, options) => {
    const targets = [{ actor: actor('Fer', 'ironstance') }];
    expect(labels(card({ targets, ...options }))).toEqual([]);
  });

  it.each(['stances', 'stanceReactions'])('aucun bouton : réglage %s coupé', (setting) => {
    settings.set(setting, false);
    expect(labels(card({ targets: [{ actor: actor('Fer', 'ironstance') }] }))).toEqual([]);
  });

  it('avec Advanced Encounters, seulement s’il reste une réaction', () => {
    const target = actor('Fer', 'ironstance');
    const message = card({ targets: [{ actor: target }] });
    combatants.set(target.uuid, [combatant(0)]);
    expect(labels(message)).toHaveLength(1);
    encounters = true;
    expect(labels(message)).toHaveLength(0);
    combatants.set(target.uuid, [combatant(1)]);
    expect(labels(message)).toHaveLength(1);
    // Avant le premier tour du combattant, ou hors du combat.
    combatants.set(target.uuid, [combatant()]);
    expect(labels(message)).toHaveLength(1);
    combatants.clear();
    expect(labels(message)).toHaveLength(1);
  });

  it('redessine les cartes d’attaque quand une posture ou une réaction change', () => {
    vi.useFakeTimers();
    const attack = card({ targets: [{ actor: actor('Fer') }] });
    messages = [attack, card({ damage: false })];
    hooks.get('updateActor')!({}, { name: 'autre' });
    vi.runAllTimers();
    expect(updateMessage).not.toHaveBeenCalled();
    hooks.get('updateActor')!({}, { flags: { 'cosmere-rpg': { mode: {} } } });
    hooks.get('updateCombatant')!({}, { flags: { [AE]: {} } });
    vi.runAllTimers();
    expect(updateMessage.mock.calls).toEqual([[attack]]);
  });
});

describe('Iron : Reactive Strike', () => {
  it('cible l’attaquant et utilise l’action de la cible', async () => {
    const target = actor('Fer', 'ironstance');
    await click(render(card({ targets: [{ actor: target }] }))[0]!);
    expect(setTarget).toHaveBeenCalledWith(true, { releaseOthers: true });
    expect(target.useItem).toHaveBeenCalledWith(target.items[0]);
  });

  it('prévient si l’action manque', async () => {
    const target = actor('Fer', 'ironstance');
    target.items.length = 0;
    await click(render(card({ targets: [{ actor: target }] }))[0]!);
    expect(warn).toHaveBeenCalledWith('warnings.noReactiveStrike Fer');
    expect(target.useItem).not.toHaveBeenCalled();
  });

  it('respecte le veto des autres modules', async () => {
    const target = actor('Fer', 'ironstance');
    const [button] = render(card({ targets: [{ actor: target }] }));
    veto = true;
    await click(button!);
    expect(target.useItem).not.toHaveBeenCalled();
  });
});

describe('Vine : Athlétisme et focus', () => {
  const setup = () => {
    encounters = true;
    const target = actor('Liane', 'vinestance');
    const own = combatant(1);
    combatants.set(target.uuid, [own]);
    const [button] = render(card({ targets: [{ actor: target }], total: 20 }));
    return { target, own, button: button! };
  };

  it('lance le test contre la défense cognitive et décompte la réaction', async () => {
    const { target, own, button } = setup();
    await click(button);
    expect(target.rollSkill).toHaveBeenCalledWith('ath', {
      messageData: { flags: { [ID]: { vine: { attacker: 'Actor.Brute', defense: 12 } } } },
    });
    expect(useReaction).toHaveBeenCalledWith(own, { name: 'vineName' });
  });

  it('ne décompte rien si le jet est annulé', async () => {
    const { target, button } = setup();
    target.rollSkill.mockResolvedValue(null);
    await click(button);
    expect(useReaction).not.toHaveBeenCalled();
  });

  const test = { attacker: 'Actor.Brute', defense: 12 };
  const testCard = (total: number, options: Parameters<typeof card>[0] = {}) =>
    card({ total, damage: false, flags: { vine: test }, ...options });

  it('propose la perte de focus sur une réussite seulement', () => {
    actor('Brute');
    expect(labels(testCard(11))).toEqual([]);
    expect(labels(testCard(12))).toEqual(['focus Brute']);
  });

  it('dit de combien repousser l’attaquant, sur une réussite seulement', () => {
    actor('Brute');
    const vine = actor('Liane', 'vinestance');
    Object.assign(vine.system, { skills: { ath: { rank: 2 } } });
    const note = (total: number) => {
      const html = document.createElement('li');
      html.innerHTML = '<div class="chat-card"></div>';
      reactions.onRenderCard({ ...testCard(total), actorSource: vine } as never, html);
      return html.querySelector('.cac-stance-card')?.textContent ?? null;
    };
    expect(note(11)).toBeNull();
    expect(note(12)).toContain('push');
  });

  it('retire le focus, sans passer sous zéro, une seule fois', async () => {
    const attacker = actor('Brute', undefined, { foc: 1 });
    const message = testCard(15);
    await click(render(message)[0]!);
    expect(attacker.update).toHaveBeenCalledWith({ 'system.resources.foc.value': 0 });
    expect(toMessage).toHaveBeenCalled();
    expect(message.setFlag).toHaveBeenCalledWith(ID, 'vine', { ...test, applied: true });
    const [applied] = render(testCard(15, { flags: { vine: { ...test, applied: true } } }));
    expect(applied!.disabled).toBe(true);
  });

  it('le lanceur sans droit sur l’attaquant est renvoyé au MJ', async () => {
    const attacker = actor('Brute', undefined, { owner: false });
    expect(labels(testCard(15))).toEqual([]);
    await click(render(testCard(15, { isAuthor: true }))[0]!);
    expect(warn).toHaveBeenCalledWith('warnings.notOwner Brute');
    expect(attacker.update).not.toHaveBeenCalled();
  });
});

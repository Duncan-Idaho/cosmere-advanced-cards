// @vitest-environment jsdom
// Les illusions et objets animés (#171) : leur nom et leur image, leur attaque, et ce que les joueurs n'en lisent pas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import type { Infusion, InfusionRule, RuleEvent } from '../src/ces';
import { BROKEN_FLAG, drawBroken, onBroken } from '../src/features/infusions/broken';
import {
  attack,
  attackFormula,
  canAttack,
  DECOY_FLAG,
  drawDecoys,
  keepSecret,
  lookOf,
  namesOf,
} from '../src/features/infusions/figure';
import { isSecret, type InfusedActor } from '../src/features/infusions/places';
import { canFall, type FallActor } from '../src/features/zero-health/system';
import { standInOf } from '../src/roll-sources/stand-in';
import { cesDouble, type CesDouble } from './ces-double';

const ID = 'cosmere-advanced-cards';
const CES = 'cosmere-enhanced-system';
const EFFECT = 'Actor.bear.ActiveEffect.e';
const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

let ces: CesDouble;
let user: { id: string; isGM: boolean };
let documents: Map<string, object>;
let rule: InfusionRule;
let infusion: Infusion;
let created: { content: string; whisper: string[]; flags: Record<string, object> }[];
let dialog: ReturnType<typeof vi.fn>;
let bear: ReturnType<typeof actor>;
let hero: ReturnType<typeof actor>;
let villain: ReturnType<typeof actor>;

const token = (uuid: string, name: string, src: string, owner: object) => ({
  uuid,
  actor: owner,
  _source: { name, texture: { src } },
});
const actor = (id: string, name: string, type: string, more: object = {}) => ({
  documentName: 'Actor',
  uuid: `Actor.${id}`,
  name,
  type,
  img: `${id}.webp`,
  isOwner: true,
  flags: {} as Record<string, object>,
  system: {
    resources: { hea: { value: 0 }, inv: { value: 2, max: 5 } },
    skills: { trs: { rank: 3 } },
    defenses: { phy: { value: 14 }, cog: { value: 12 }, spi: { value: 13 } },
  },
  testUserPermission: ({ id: one }: { id: string }) => one === 'me' && type === 'character',
  getDependentTokens: () => [] as object[],
  useItem: vi.fn(async (item: object) => void item),
  ...more,
});

class FakeItem {
  uuid: string;
  constructor(
    public data: { _id: string; system: Record<string, Record<string, unknown>> },
    { parent }: { parent: { uuid: string } },
  ) {
    this.uuid = `${parent.uuid}.Item.${data._id}`;
  }
}

beforeEach(() => {
  ces = cesDouble();
  user = { id: 'me', isGM: false };
  created = [];
  rule = { surge: 'ill', into: ['character'], token: { solid: 'trs' } };
  hero = actor('hero', 'Kal', 'character');
  villain = actor('villain', 'Moash', 'adversary');
  bear = actor('bear', 'Ours', 'adversary');
  bear.flags = { [CES]: { infusion: 'one' } };
  const own = token('Scene.s.Token.bear', 'Ours', 'bear-token.webp', bear);
  bear.getDependentTokens = () => [own];
  infusion = {
    id: 'one',
    author: hero.uuid,
    surge: 'ill',
    target: 'character',
    points: 2,
    madeCarrier: true,
    effect: EFFECT,
    carrier: { type: 'actor', uuid: bear.uuid, name: 'Ours' },
  } as unknown as Infusion;
  documents = new Map<string, object>([
    ...[hero, villain, bear].map((one) => [one.uuid, one] as const),
    [EFFECT, { origin: 'Actor.hero.Item.ill' }],
    ['Actor.hero.Item.ill', { uuid: 'Actor.hero.Item.ill', actor: hero }],
    ['Actor.villain.Item.ill', { uuid: 'Actor.villain.Item.ill', actor: villain }],
    ['Tile.t', { texture: { src: 'crate.svg' } }],
  ]);
  ces.api.catalog.find.mockImplementation(() => ({ infuses: rule }));
  ces.api.infusions.get.mockImplementation(() => infusion);
  dialog = vi.fn(async () => 'keen');
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    modules: ces.modules,
    users: Object.assign(
      [
        { id: 'gm', isGM: true },
        { id: 'me', isGM: false },
      ],
      { activeGM: {} },
    ),
    scenes: [{ tokens: [own] }],
  });
  vi.stubGlobal('canvas', { tokens: { controlled: [] } });
  vi.stubGlobal('CONFIG', { Item: { documentClass: FakeItem } });
  vi.stubGlobal('foundry', {
    utils: { randomID: () => 'temp' },
    applications: { api: { DialogV2: { wait: dialog } } },
  });
  vi.stubGlobal('Hooks', { call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: (typeof created)[number]) => void created.push(data),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('ce que l’on voit', () => {
  it('le nom et l’image du jeton, de la tuile, ou le nom seul', () => {
    expect(lookOf(infusion)).toEqual({ name: 'Ours', img: 'bear-token.webp' });
    const carrier = { type: 'actor', uuid: hero.uuid, name: 'Kal' };
    const crate = { ...infusion, madeCarrier: undefined, carrier, location: 'Caisse' };
    expect(lookOf({ ...crate, tile: 'Tile.t' } as unknown as Infusion)).toEqual({
      name: 'Caisse',
      img: 'crate.svg',
    });
    expect(lookOf(crate as unknown as Infusion)).toEqual({ name: 'Caisse' });
  });

  it('dit une fois plusieurs jetons pareils', () => {
    expect(namesOf(['Ours', 'Ours', 'Loup'])).toBe('Ours × 2, Loup');
  });
});

describe('l’attaque', () => {
  const used = () => hero.useItem.mock.calls[0]![0] as FakeItem;

  it('part de l’auteur, avec sa surge et le dé de ses rangs, depuis le jeton', async () => {
    await attack(hero as unknown as InfusedActor, infusion, []);
    const { activation, damage } = used().data.system;
    expect(activation).toMatchObject({ skill: 'ill', cost: { type: 'act', value: 1 } });
    expect(damage).toEqual({ formula: '2d8', type: 'keen', skill: 'ill' });
    expect(standInOf(used())).toBe('Scene.s.Token.bear');
  });

  it('les rangs font le dé, du d4 au d12', () => {
    expect([0, 1, 2, 5, 7].map(attackFormula)).toEqual(['2d4', '2d4', '2d6', '2d12', '2d12']);
  });

  it('d’un objet animé : impact, sans question ; fenêtre fermée : rien', async () => {
    dialog.mockResolvedValue(null);
    await attack(hero as unknown as InfusedActor, infusion, []);
    expect(hero.useItem).not.toHaveBeenCalled();
    dialog.mockClear();
    await attack(hero as unknown as InfusedActor, { ...infusion, surge: 'tsn' }, []);
    expect(dialog).not.toHaveBeenCalled();
    expect(used().data.system.damage!.type).toBe('impact');
  });

  it('une illusion de lumière n’attaque pas', () => {
    expect(canAttack(infusion)).toBe(true);
    rule.token = {};
    expect(canAttack(infusion)).toBe(false);
  });
});

describe('l’illusion d’un PNJ', () => {
  const message = (data: object) => ({
    flags: { 'cosmere-rpg': { message: data } },
    updateSource: vi.fn(),
  });
  const zero = [{ uuid: 'Actor.bear', def: { phy: 0, cog: 0, spi: 0 } }];

  it('son attaque et l’usage de son action sont au MJ seul, jet compris', async () => {
    const hidden = { whisper: ['gm'], [`flags.${ID}.gmOnly`]: true };
    villain.useItem.mockImplementation(async (item) => {
      const card = message({ item: (item as FakeItem).uuid });
      keepSecret(card);
      expect(card.updateSource).toHaveBeenCalledWith(expect.objectContaining(hidden));
      return null;
    });
    await attack(villain as unknown as InfusedActor, infusion, []);
    expect(villain.useItem).toHaveBeenCalledOnce();
    const use = message({ item: 'Actor.villain.Item.ill' });
    keepSecret(use);
    expect(use.updateSource).toHaveBeenCalledWith(expect.objectContaining(hidden));
    const own = message({ item: 'Actor.hero.Item.ill' });
    keepSecret(own);
    expect(own.updateSource).not.toHaveBeenCalled();
  });

  it('ses défenses à 0 se lisent comme celles de son modèle, sinon ordinaires ; pas pour le MJ', () => {
    infusion.author = villain.uuid;
    const plain = message({ targets: zero });
    keepSecret(plain);
    const decoys = [{ uuid: 'Actor.bear', def: { phy: 10, cog: 10, spi: 10 } }];
    expect(plain.updateSource).toHaveBeenCalledWith({ [`flags.${ID}.${DECOY_FLAG}`]: decoys });
    const guard = token('Scene.s.Token.guard', 'Ours', 'bear-token.webp', villain);
    (game as unknown as { scenes: object[] }).scenes.push({ tokens: [guard] });
    const copied = message({ targets: zero });
    keepSecret(copied);
    const def = { phy: 14, cog: 12, spi: 13 };
    expect(copied.updateSource).toHaveBeenCalledWith({
      [`flags.${ID}.${DECOY_FLAG}`]: [{ uuid: 'Actor.bear', def }],
    });

    const html = document.createElement('div');
    const cell = '<span class="result">0 <i class="success"></i></span>';
    html.innerHTML = `<li class="target" data-uuid="Actor.bear">${cell.repeat(3)}</li>`;
    const card = {
      d20Rolls: [{ total: 12 }],
      getFlag: (scope: string) => (scope === ID ? [{ uuid: 'Actor.bear', def }] : zero),
    };
    user = { id: 'gm', isGM: true };
    drawDecoys(card as never, html);
    expect(html.textContent).toBe('0 0 0 ');
    user = { id: 'me', isGM: false };
    drawDecoys(card as never, html);
    expect(html.textContent).toBe('14 12 13 ');
    expect(html.querySelectorAll('.success')).toHaveLength(1);
  });

  it('les défenses de l’illusion d’un joueur ne sont pas maquillées', () => {
    const card = message({ targets: zero });
    keepSecret(card);
    expect(card.updateSource).not.toHaveBeenCalled();
  });

  it('un personnage sans joueur est au MJ, comme un adversaire', () => {
    expect(isSecret(villain as unknown as InfusedActor)).toBe(true);
    expect(isSecret({ ...hero, hasPlayerOwner: false } as unknown as InfusedActor)).toBe(true);
    expect(isSecret({ ...hero, hasPlayerOwner: true } as unknown as InfusedActor)).toBe(false);
  });
});

describe('à 0 santé', () => {
  const due = {
    rule: 'infusion.broken',
    phase: 'due',
    label: 'Ours is at 0 health.',
    request: { rule: 'infusion.broken', actor: 'Actor.bear', data: {} },
  } as unknown as RuleEvent;

  it('une carte, à qui possède l’auteur, avec un bouton qui finit l’infusion', async () => {
    await onBroken(due);
    expect(created[0]!.whisper).toEqual(['gm', 'me']);
    const html = document.createElement('div');
    html.innerHTML = created[0]!.content;
    const flags = created[0]!.flags[ID] as Record<string, unknown>;
    const card = { isContentVisible: true, getFlag: (_: string, key: string) => flags[key] };
    expect(flags[BROKEN_FLAG]).toEqual(due.request);
    drawBroken(card as never, html);
    html.querySelector('button')!.click();
    expect(ces.api.rules.run).toHaveBeenCalledWith(due.request);
  });

  it('d’un PNJ, au MJ seul ; en auto, pas de carte', async () => {
    infusion.author = villain.uuid;
    await onBroken(due);
    expect(created[0]!.whisper).toEqual(['gm']);
    await onBroken({ ...due, phase: 'done' });
    expect(created).toHaveLength(1);
  });

  it('un jeton créé ne reçoit pas la carte de la santé à 0', () => {
    expect(canFall(bear as unknown as FallActor)).toBe(false);
    expect(canFall(villain as unknown as FallActor)).toBe(true);
  });
});

// @vitest-environment jsdom
// Ce que le socle dit d'un jet, en sources : états du lanceur et des cibles, posture, puis les hooks du système.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as conditions from '../src/features/conditions';
import * as stances from '../src/features/stances';
import { registerRollSources, type RollContext, type RollItem } from '../src/roll-sources';
import { resolvedSources } from '../src/roll-sources/ces';
import { cesDouble, type CesDouble, type FakeToken } from './ces-double';
import { fakeRoll, openDialog } from './roll-doubles';

let hooks: Map<string, (...args: unknown[]) => unknown>;
let settings: Map<string, unknown>;
let targets: Set<unknown>;
let ces: CesDouble;
let next = 0;

const actor = (...statuses: string[]) => ({
  uuid: `Actor.${next++}`,
  items: [{ name: 'Flame', system: { id: 'flamestance', modality: 'stance' } }],
  statuses: new Set(statuses),
  stance: undefined as string | undefined,
  exhausted: undefined as number[] | undefined,
  getActiveTokens: undefined as (() => FakeToken[]) | undefined,
});

/** Un jeton visé, à `column` cases de l'origine. */
function aim(name: string, statuses: string[] = [], { column = 1, hidden = false } = {}) {
  const document = {
    uuid: `Token.${name}`,
    name,
    x: column,
    y: 0,
    hidden,
    actor: actor(...statuses),
  };
  ces.tokens.set(document.uuid, document);
  targets.add({ name, document });
  return document;
}

const weapon = (type: string): RollItem => ({
  system: { id: 'strike', damage: { type: 'keen' } },
  parent: { system: { attack: { type } } },
});
const MELEE = weapon('melee');

const lookup = (key: string) => (en as Record<string, string>)[key] ?? key;
const format = (key: string, data: Record<string, string> = {}) =>
  lookup(key).replace(/\{(\w+)\}/g, (_, name: string) => data[name]!);

beforeEach(() => {
  hooks = new Map();
  settings = new Map();
  targets = new Set();
  ces = cesDouble();
  vi.stubGlobal('game', {
    i18n: { localize: lookup, format },
    modules: ces.modules,
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        settings.set(key, data.default),
      get: (_: string, key: string) => settings.get(key),
    },
    user: { targets },
  });
  vi.stubGlobal('CONFIG', {});
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
    once: () => {},
  });
});

afterEach(() => vi.unstubAllGlobals());

const sources = (context: Partial<RollContext>, ...statuses: string[]) =>
  resolvedSources(
    { actor: actor(...statuses), skill: 'inm', isAttack: false, opportunity: null, ...context },
    () => true,
  );
const key = (name: string) => `cosmere-advanced-cards.rolls.notes.${name}`;

describe('états de l’acteur', () => {
  it('sans état : rien', () => {
    expect(sources({})).toEqual([]);
  });

  it('Restrained : désavantage sur tout test, avec le rappel du socle', () => {
    for (const skill of ['inm', 'prc', null]) {
      expect(sources({ skill }, 'restrained')).toEqual([
        {
          name: 'Restrained',
          mode: 'disadvantage',
          message: expect.stringMatching(/^Restrained.*escape/) as string,
        },
      ]);
    }
  });

  it('Empowered : avantage sur tout test', () => {
    expect(sources({}, 'empowered')).toMatchObject([{ name: 'Empowered', mode: 'advantage' }]);
  });

  it('Disoriented : désavantage en Perception sans le rappel, simple rappel ailleurs', () => {
    expect(sources({ skill: 'prc' }, 'disoriented')).toMatchObject([
      { name: 'Disoriented', mode: 'disadvantage' },
    ]);
    expect(sources({ skill: 'inm' }, 'disoriented')).toEqual([
      { name: 'Disoriented', message: expect.stringContaining('Disoriented') as string },
    ]);
  });

  it('Exhausted porté par plusieurs effets : une pénalité, la somme', () => {
    const tired = { ...actor(), exhausted: [2, 3] };
    expect(sources({ actor: tired })).toEqual([{ name: 'Exhausted, Exhausted', penalty: 5 }]);
  });

  it('Determined : l’acteur à qui la carte offre l’opportunité', () => {
    const roller = actor('determined');
    expect(sources({ actor: roller })).toEqual([{ name: 'Determined', determined: roller.uuid }]);
  });

  it('un bonus, un seuil de complication ou un autre dé écrits dans un effet', () => {
    const entry = (data: object) => ({
      id: 'effect:x:0',
      source: { uuid: 'x', label: 'Charme' },
      label: 'Charme',
      outcome: 'applied',
      ...data,
    });
    ces.api.rolls.resolve = (() => ({
      modifiers: [
        entry({ id: 'a', kind: 'bonus', value: 2 }),
        entry({ id: 'b', kind: 'complication', value: 3 }),
        entry({ id: 'c', kind: 'advantage', die: 'plot' }),
      ],
    })) as never;
    expect(sources({})).toEqual([
      { name: 'Charme', bonus: 2 },
      { name: 'Charme', complication: 3 },
      { name: 'Charme', message: key('advantage.plot') },
    ]);
  });
});

describe('états des cibles', () => {
  const attack = (item: RollItem = MELEE, roller = actor()) =>
    sources({ isAttack: true, item, actor: roller });

  it('Prone : avantage quand toutes sont à terre, une seule source', () => {
    aim('A', ['prone']);
    expect(attack()).toMatchObject([{ name: 'Prone', mode: 'advantage' }]);
    aim('B', ['prone']);
    expect(attack()).toHaveLength(1);
  });

  it('Prone : une partie des cibles seulement, une note qui les nomme', () => {
    aim('A', ['prone']);
    aim('B');
    expect(attack()).toEqual([{ name: 'Prone', message: key('partial'), targets: 'A' }]);
  });

  it('Prone : rien à distance ni hors d’allonge, une note si le type est douteux', () => {
    aim('A', ['prone'], { column: 3 });
    expect(attack(weapon('ranged'))).toEqual([]);
    const at = { uuid: 'Token.moi', x: 0, y: 0, actor: null };
    expect(attack(MELEE, { ...actor(), getActiveTokens: () => [at] })).toEqual([]);
    const shot = { system: { description: { value: 'range 80/320 ft' } } };
    expect(attack(shot)).toEqual([{ name: 'Prone', message: key('doubtful') }]);
  });

  it('un lanceur sans jeton sur la scène est réputé au contact', () => {
    aim('A', ['prone'], { column: 9 });
    expect(attack()).toMatchObject([{ mode: 'advantage' }]);
  });

  it('Braced : désavantage, avec le rappel du couvert', () => {
    aim('A', ['braced']);
    expect(attack()).toEqual([{ name: 'Braced', mode: 'disadvantage', message: key('braced') }]);
  });

  it('Braced : une seule cible suffit à pénaliser toute l’attaque, et la source la nomme', () => {
    aim('A', ['braced']);
    aim('B');
    expect(attack()).toEqual([
      {
        name: 'Braced',
        mode: 'disadvantage',
        message: key('bracedSome'),
        targets: 'A',
        firstDie: true,
      },
    ]);
  });

  it('hors attaque ou jeton caché : rien', () => {
    aim('A', ['prone', 'braced']);
    expect(sources({ item: MELEE })).toEqual([]);
    targets.clear();
    aim('B', ['prone', 'braced'], { hidden: true });
    expect(attack()).toEqual([]);
  });
});

describe('par les hooks du système', () => {
  beforeEach(() => {
    stances.register();
    conditions.register();
    registerRollSources();
  });

  function card(roll: object) {
    const html = document.createElement('div');
    html.innerHTML = '<div class="chat-card"></div>';
    for (const feature of [stances, conditions]) {
      feature.onRenderCard({ rolls: [roll] } as never, html);
    }
    return [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);
  }

  function skillRoll(roller: object) {
    vi.stubGlobal('ChatMessage', { getSpeakerActor: () => roller });
    const roll = fakeRoll({ advantageMode: 'none' });
    hooks.get('cosmere-rpg.preSkillRoll')!(roll, roller, {
      data: { skill: { id: 'inm' }, context: 'Skill' },
      messageData: { speaker: {} },
    });
    roll.evaluate();
    return roll;
  }

  function attackRoll(roller = actor()) {
    const roll = fakeRoll({ advantageMode: 'none' });
    hooks.get('cosmere-rpg.preAttackRoll')!(
      roll,
      { ...MELEE, actor: roller },
      { data: { skill: { id: 'lwp' }, context: 'Attack' } },
    );
    roll.evaluate();
    return roll;
  }

  it('Flamestance et Restrained s’annulent, une seule fois', () => {
    const roll = skillRoll({ ...actor('restrained'), stance: 'flamestance' });
    expect(roll.options.advantageMode).toBe('none');
    expect(card(roll)).toEqual([
      'Flame: its advantage cancels a disadvantage.',
      'Restrained: its disadvantage cancels an advantage.',
      expect.stringContaining('escape'),
    ]);
  });

  it('réglage coupé : aucun état n’agit, la posture reste', () => {
    settings.set('conditions', false);
    const roll = skillRoll({ ...actor('restrained'), stance: 'flamestance' });
    expect(roll.options.advantageMode).toBe('advantage');
    expect(card(roll)).toEqual(['Flame: advantage on the d20.']);
  });

  it('attaque avec fenêtre : la frappe d’une arme contre une cible à terre', () => {
    aim('A', ['prone']);
    const options = { skillTest: { skill: 'lwp' } as { cacSources?: unknown } };
    hooks.get('cosmere-rpg.preAttackRollConfiguration')!(options, { ...MELEE, actor: actor() });
    const dialog = openDialog(hooks, {}, { test: options.skillTest });
    expect(dialog.app.data.skillTest.advantageMode).toBe('advantage');
    expect(dialog.note()).toContain('Prone');
  });

  /** Les deux dés tels que Foundry les garde : dans l'ordre du lancer. */
  const thrown = (roll: ReturnType<typeof fakeRoll>, first: number, second: number) => {
    const kept = Math.min(first, second);
    const results = [first, second].map((result) => ({ result, active: result === kept }));
    return { ...roll, terms: [{ results }], total: kept + 4, _total: kept + 4 };
  };

  it('une cible Braced sur deux : la carte la nomme et donne le premier dé pour l’autre', () => {
    aim('Kal', ['braced']);
    aim('Syl');
    const roll = attackRoll();
    expect(roll.options.advantageMode).toBe('disadvantage');
    const lines = card(thrown(roll, 15, 3));
    expect(lines[0]).toBe('Braced: disadvantage on the d20.');
    expect(lines[1]).toContain('because of Kal');
    expect(lines[2]).toBe('First d20 rolled: 15, for a total of 19 against the other targets.');
  });

  it('le premier dé n’est pas donné quand un autre désavantage vaut pour toutes', () => {
    aim('Kal', ['braced']);
    aim('Syl');
    const lines = card(thrown(attackRoll(actor('restrained')), 15, 3));
    expect(lines.join()).not.toContain('First d20');
  });

  it('toutes les cibles Braced : pas de premier dé à lire', () => {
    aim('Kal', ['braced']);
    expect(card(thrown(attackRoll(), 15, 3)).join()).not.toContain('First d20');
  });
});

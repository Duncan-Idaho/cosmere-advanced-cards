// @vitest-environment jsdom
// Plusieurs sources sur un même jet (#65) : la règle de combinaison, puis les hooks du système joués sur des doublures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as conditions from '../src/features/conditions';
import { exhaustedLevel, hasCondition } from '../src/features/conditions/state';
import * as stances from '../src/features/stances';
import {
  addRollProvider,
  imposeDisadvantage,
  registerRollSources,
  type RollSource,
} from '../src/roll-sources';
import { combine, type Combination, type Mode, type Sense } from '../src/roll-sources/rules';
import { fakeRoll, openDialog, type DialogOptions, type Roll } from './roll-doubles';

/** Ce que les états apportent : doublés ici ; les vrais sont essayés par `conditions.test.ts`. */
const provided = vi.hoisted(() => ({ sources: [] as RollSource[] }));
vi.mock('../src/features/conditions/rolls', () => ({ conditionSources: () => provided.sources }));

const state = (...modes: Sense[]): Combination => ({
  sources: modes.map((mode) => ({ effect: { mode, outcome: 'applied' } })),
});
const outcomes = ({ sources }: Combination) =>
  sources.map(({ effect }) => [effect!.outcome, effect!.die].filter(Boolean).join(' '));

describe('combinaison', () => {
  const A = 'advantage';
  const D = 'disadvantage';
  it.each<[string, Sense[], [Mode, Mode], [Mode, Mode], string[]]>([
    ['une source seule', [D], ['none', 'none'], [D, 'none'], ['applied d20']],
    ['même sens', [A, A], ['none', 'none'], [A, 'none'], ['applied d20', 'elsewhere']],
    ['sens contraire', [A, D], ['none', 'none'], ['none', 'none'], ['cancelled', 'cancelled']],
    [
      'deux désavantages contre un avantage',
      [A, D, D],
      ['none', 'none'],
      [D, 'none'],
      ['cancelled', 'cancelled', 'applied d20'],
    ],
    ['le joueur a posé le même mode', [D], [D, 'none'], [D, 'none'], ['elsewhere']],
    ['le joueur a posé le mode contraire', [D], [A, 'none'], ['none', 'none'], ['cancelled']],
    [
      'deux désavantages contre l’avantage du joueur',
      [D, D],
      [A, 'none'],
      [D, 'none'],
      ['cancelled', 'applied d20'],
    ],
    ['dé d’intrigue contraire : annulé', [D], ['none', A], ['none', 'none'], ['cancelled']],
    ['dé d’intrigue de même sens : gardé', [D], ['none', D], [D, D], ['applied d20']],
    [
      'd20 et dé d’intrigue contraires, deux sources',
      [D, D],
      [A, A],
      ['none', 'none'],
      ['cancelled', 'cancelled'],
    ],
    [
      'les sources s’annulent entre elles : les dés du joueur restent',
      [A, D],
      [A, D],
      [A, D],
      ['cancelled', 'cancelled'],
    ],
  ])('%s', (_, sources, [d20, plot], [d20After, plotAfter], expected) => {
    const combination = state(...sources);
    expect(combine(combination, { d20, plot, damage: [] })).toEqual({
      d20: d20After,
      plot: plotAfter,
      damage: [],
    });
    expect(outcomes(combination)).toEqual(expected);
  });
});

let hooks: Map<string, (...args: unknown[]) => unknown>;
let settings: Map<string, unknown>;

/** Un acteur en Flamestance. */
const actor = {
  getMode: () => 'flamestance',
  items: [{ name: 'Flame', system: { id: 'flamestance', modality: 'stance' } }],
  statuses: new Set<string>(),
  appliedEffects: [],
};

const provide = (...sources: RollSource[]) => (provided.sources = sources);
const penalty = (name: string): RollSource => ({ name, mode: 'disadvantage' });
const bonus = (name: string): RollSource => ({ name, mode: 'advantage' });

beforeEach(() => {
  provide();
  hooks = new Map();
  settings = new Map();
  const format = (key: string, data: Record<string, string> = {}) =>
    ((en as Record<string, string>)[key] ?? key).replace(
      /\{(\w+)\}/g,
      (_, name: string) => data[name]!,
    );
  vi.stubGlobal('game', {
    i18n: { format },
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        settings.set(key, data.default),
      get: (_: string, key: string) => settings.get(key),
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
    once: () => {},
  });
  vi.stubGlobal('ChatMessage', { getSpeakerActor: () => actor });
  stances.register();
  conditions.register();
  registerRollSources();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function card(roll: { options: object }) {
  const html = document.createElement('div');
  html.innerHTML = '<div class="chat-card"></div>';
  for (const feature of [stances, conditions]) {
    feature.onRenderCard({ rolls: [roll] } as never, html);
  }
  return [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);
}

type Kind = 'compétence' | 'objet' | 'attaque';
const KINDS: Kind[] = ['compétence', 'objet', 'attaque'];

/** Un test d'Intimidation, par le hook de chaque sorte de jet. */
function preRoll(kind: Kind, options: Record<string, unknown> = {}, extra = {}) {
  const roll = fakeRoll(options);
  const context = { compétence: 'Skill', objet: 'Item', attaque: 'Attack' }[kind];
  const data = { skill: { id: 'inm' }, context };
  const config = { data, messageData: { speaker: {} }, ...extra };
  hooks.get(`cosmere-rpg.pre${context}Roll`)!(roll, { actor }, config);
  return { roll, data };
}

/** Ouvre la fenêtre du jet ; `submit` la valide et rend le jet évalué. */
function open(kind: Kind, options: DialogOptions = {}, preset: Mode = 'none') {
  if (kind !== 'attaque') {
    const { roll, data } = preRoll(kind);
    const window = openDialog(hooks, data, options);
    return { window, submit: () => (window.submit(roll), roll) };
  }
  const attack = { skillTest: { skill: 'inm', advantageMode: preset } as Record<string, unknown> };
  hooks.get('cosmere-rpg.preAttackRollConfiguration')!(attack, { actor });
  const window = openDialog(hooks, {}, { ...options, test: attack.skillTest });
  const submit = () => {
    const { skillTest, plotDie } = window.app.data;
    const chosen = {
      advantageMode: skillTest.advantageMode,
      advantageModePlot: plotDie.advantageMode,
      plotDie: !!options.plot,
    };
    const { roll } = preRoll('attaque', chosen, { cacSources: attack.skillTest.cacSources });
    roll.evaluate();
    return roll;
  };
  return { window, submit };
}

const mode = (roll: Roll) => roll.options.advantageMode ?? 'none';

describe('même résultat pour chaque sorte de jet, avec et sans fenêtre', () => {
  const CASES: [string, RollSource[], Mode, string[]][] = [
    [
      'posture et état de même sens',
      [bonus('Empowered')],
      'advantage',
      [
        'Flame: advantage on the d20.',
        'Empowered grants an advantage, not placed: the d20 already had one. Pick another die.',
      ],
    ],
    [
      'posture et état de sens contraire',
      [penalty('Restrained')],
      'none',
      [
        'Flame: its advantage cancels a disadvantage.',
        'Restrained: its disadvantage cancels an advantage.',
      ],
    ],
    [
      'deux désavantages contre un avantage',
      [penalty('Restrained'), penalty('Disoriented')],
      'disadvantage',
      [
        'Flame: its advantage cancels a disadvantage.',
        'Restrained: its disadvantage cancels an advantage.',
        'Disoriented: disadvantage on the d20.',
      ],
    ],
  ];
  for (const kind of KINDS) {
    it.each(CASES)(`${kind} : %s`, (_, sources, expected, lines) => {
      provide(...sources);
      const { roll } = preRoll(kind, { advantageMode: 'none' });
      roll.evaluate();
      const { window, submit } = open(kind);
      expect(window.app.data.skillTest.advantageMode).toBe(expected);
      for (const done of [roll, submit()]) {
        expect(mode(done)).toBe(expected);
        expect(card(done)).toEqual(lines);
      }
      expect(roll.terms[0]).toMatchObject({
        number: expected === 'none' ? 1 : 2,
        modifiers: { none: [], advantage: ['kh'], disadvantage: ['kl'] }[expected],
      });
    });
  }

  it('attaque : mode déjà posé avant la fenêtre', () => {
    provide(penalty('Restrained'), penalty('Disoriented'));
    // L'avantage du joueur et celui de la posture annulent les deux désavantages.
    expect(mode(open('attaque', {}, 'advantage').submit())).toBe('none');
  });
});

describe('les clics du joueur ont le dernier mot', () => {
  it('un mode retiré n’est pas reposé, ni remplacé par une autre source', () => {
    provide(bonus('Empowered'));
    const { window, submit } = open('compétence');
    window.left(window.d20);
    expect(window.app.data.skillTest.advantageMode).toBe('none');
    expect(window.note()).toContain('Flame: advantage removed.');
    expect(window.note()).toContain('Empowered: advantage not placed.');
    const roll = submit();
    expect(mode(roll)).toBe('none');
    expect(card(roll)).toEqual([]);
  });

  it('le second avantage va sur le dé choisi', () => {
    provide(bonus('Empowered'));
    const { window, submit } = open('objet', { plot: true });
    expect(window.note()).toContain('pick another die');
    window.left(window.plotDie!);
    expect(card(submit())).toEqual([
      'Flame: advantage on the d20.',
      'Empowered: advantage on the plot die.',
    ]);
  });

  it('chaque source a son dé de dégâts', () => {
    provide(bonus('Empowered'), bonus('Prone'));
    const { window, submit } = open('attaque', { damage: 2 });
    window.left(window.damageDice[0]!);
    expect(window.note()).toContain('Prone grants an advantage, but the d20 already has one');
    window.left(window.damageDice[1]!);
    expect(card(submit()).filter((line) => line!.includes('damage'))).toHaveLength(2);
  });

  it('un désavantage sur un autre dé annule d’abord l’avantage pas posé', () => {
    provide(bonus('Empowered'));
    const { window } = open('compétence', { plot: true });
    window.right(window.plotDie!);
    expect(window.app.data.skillTest.advantageMode).toBe('advantage');
    expect(window.app.data.plotDie.advantageMode).toBe('none');
    expect(window.note()).toContain('Empowered: its advantage cancels');
  });

  it('un désavantage se retire d’un clic droit, et un clic gauche l’annule', () => {
    actor.getMode = () => 'stonestance';
    provide(penalty('Restrained'));
    const removed = open('compétence').window;
    removed.right(removed.d20);
    expect(removed.app.data.skillTest.advantageMode).toBe('none');
    expect(removed.note()).toContain('Restrained: disadvantage removed.');

    const cancelled = open('compétence').window;
    cancelled.left(cancelled.d20);
    expect(cancelled.app.data.skillTest.advantageMode).toBe('none');
    expect(cancelled.note()).toContain('cancels an advantage');
    actor.getMode = () => 'flamestance';
  });
});

describe('autres effets', () => {
  it('simple message : dans la fenêtre et sur la carte, sans toucher aux dés', () => {
    provide({ name: 'Disoriented', message: 'message pour {name}' });
    actor.getMode = () => 'stonestance';
    const { window, submit } = open('compétence');
    expect(window.note()).toBe('message pour Disoriented');
    const roll = submit();
    expect(card(roll)).toEqual(['message pour Disoriented']);
    expect(mode(roll)).toBe('none');
    actor.getMode = () => 'flamestance';
  });

  it('plusieurs seuils d’opportunité : le plus bas, sauf décoché', () => {
    provide({ name: 'a', opportunity: 18 }, { name: 'b', opportunity: 17 });
    const { roll } = preRoll('objet');
    roll.evaluate();
    expect(roll.options.opportunity).toBe(17);

    const { window, submit } = open('objet');
    const box = window.element.querySelectorAll<HTMLInputElement>('.cac-opportunity')[1]!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(submit().options.opportunity).toBe(18);
  });

  it('l’erreur d’une fonction n’écarte pas les sources des autres', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    addRollProvider('conditions', () => {
      throw new Error('essai');
    });
    const { roll } = preRoll('compétence');
    roll.evaluate();
    expect(mode(roll)).toBe('advantage');
    expect(error).toHaveBeenCalledOnce();
  });

  it('fenêtre d’attaque sans source : le jet qui suit ne les relit pas', () => {
    provide();
    actor.getMode = () => 'stonestance';
    const { submit } = open('attaque');
    actor.getMode = () => 'flamestance';
    expect(mode(submit())).toBe('none');
  });
});

describe('désavantage imposé (« Soigner » sur soi)', () => {
  /** Comme `heal/use.ts` : inscrit avant les sources, donc appliqué après elles. */
  function selfTreatment(sources: RollSource[], options: Record<string, unknown> = {}) {
    provide(...sources);
    const roll = fakeRoll(options);
    const { evaluate } = roll;
    roll.evaluate = vi.fn(() => {
      imposeDisadvantage(roll);
      evaluate();
    });
    const data = { skill: { id: 'med' }, context: 'Item' };
    hooks.get('cosmere-rpg.preItemRoll')!(roll, { actor }, { data });
    return { roll, data };
  }

  it.each<[string, RollSource[], Mode, Mode, string[]]>([
    ['sans source', [], 'none', 'disadvantage', []],
    ['avantage du joueur : annulé', [], 'advantage', 'none', []],
    ['déjà un désavantage', [], 'disadvantage', 'disadvantage', []],
    [
      'un état donne un avantage : les deux s’annulent',
      [bonus('Empowered')],
      'none',
      'none',
      ['Empowered: its advantage cancels a disadvantage.'],
    ],
    [
      'un état donne aussi un désavantage : il reste à placer',
      [penalty('Restrained')],
      'none',
      'disadvantage',
      ['Restrained gives a disadvantage, not placed: the d20 already had one. Pick another die.'],
    ],
    [
      'avantage pas posé : il s’annule, celui du joueur reste',
      [bonus('Empowered')],
      'advantage',
      'advantage',
      ['Empowered: its advantage cancels a disadvantage.'],
    ],
  ])('%s', (_, sources, before, after, lines) => {
    const { roll } = selfTreatment(sources, { advantageMode: before });
    roll.evaluate();
    expect(mode(roll)).toBe(after);
    expect(roll.terms[0]!.number).toBe(after === 'none' ? 1 : 2);
    expect(card(roll)).toEqual(lines);
  });

  it('après la fenêtre', () => {
    const { roll, data } = selfTreatment([bonus('Empowered')]);
    openDialog(hooks, data).submit(roll);
    expect(mode(roll)).toBe('none');
    expect(card(roll)).toEqual(['Empowered: its advantage cancels a disadvantage.']);
  });
});

describe('cartes déjà publiées avec une posture', () => {
  it.each([
    [{ advantage: { outcome: 'applied', die: 'd20' } }, 'Flame: advantage on the d20.'],
    [{ advantage: { outcome: 'cancelled' } }, 'Flame: its advantage cancels a disadvantage.'],
    [{ opportunity: { value: 18 } }, 'Flame: opportunity on 18 or more on the d20.'],
  ])('%j', (saved, line) => {
    const cacStance = { stance: 'flamestance', name: 'Flame', ...saved };
    expect(card({ options: { cacStance } })).toEqual([line]);
  });
});

describe('États : jets', () => {
  it('un réglage, actif par défaut ; coupé, les états n’apportent rien', () => {
    expect(conditions.isActive()).toBe(true);
    provide(penalty('Restrained'));
    const both = preRoll('compétence').roll;
    both.evaluate();
    expect(card(both)).toHaveLength(2);
    settings.set('conditions', false);
    expect(conditions.isActive()).toBe(false);
    const stanceOnly = preRoll('compétence').roll;
    stanceOnly.evaluate();
    expect(card(stanceOnly)).toEqual(['Flame: advantage on the d20.']);
  });

  const effect = (stacks: number | null | undefined, ...statuses: string[]) => ({
    statuses: new Set(statuses),
    system: { stacks },
  });

  it('présence d’un état, et niveau d’Exhausted additionné sur les effets', () => {
    const tired = {
      statuses: new Set(['exhausted']),
      appliedEffects: [
        effect(2, 'exhausted'),
        effect(null, 'exhausted', 'slowed'),
        effect(4, 'afflicted'),
      ],
    };
    expect(hasCondition(tired, 'exhausted')).toBe(true);
    expect(hasCondition(tired, 'prone')).toBe(false);
    expect(exhaustedLevel(tired)).toBe(3);
    expect(exhaustedLevel({ statuses: new Set(), appliedEffects: [] })).toBe(0);
  });
});

// @vitest-environment jsdom
// Jets en posture (#37) : les hooks du système joués sur des doublures du jet et de ses fenêtres.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as stances from '../src/features/stances';
import { registerRollSources } from '../src/roll-sources';
import type { Mode } from '../src/roll-sources/rules';
import { cesDouble } from './ces-double';
import { fakeRoll, openDialog, type DialogOptions, type Roll } from './roll-doubles';

let values: Map<string, unknown>;
let registered: Map<string, { default: unknown }>;
let hooks: Map<string, (...args: unknown[]) => unknown>;
let speaking: unknown;

const format = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

beforeEach(() => {
  values = new Map();
  registered = new Map();
  hooks = new Map();
  speaking = null;
  vi.stubGlobal('game', {
    i18n: { format, localize: format },
    modules: cesDouble().modules,
    settings: {
      register: (namespace: string, key: string, data: { default: unknown }) =>
        registered.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(key) ?? registered.get(`${namespace}.${key}`)!.default,
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
    once: () => {},
  });
  vi.stubGlobal('ChatMessage', { getSpeakerActor: () => speaking });
  stances.register();
  registerRollSources();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function actor(stance?: string) {
  return {
    uuid: 'Actor.a',
    statuses: new Set<string>(),
    stance,
    items: [{ name: `Talent ${stance}`, system: { id: stance, modality: 'stance' } }],
  };
}

const dialog = (data: object, options?: DialogOptions) => openDialog(hooks, data, options);

/** `actor.rollSkill` : la source du jet est vide, l'acteur est celui qui parle. */
function skillRoll(stance: string | undefined, skill: string, options = {}) {
  speaking = actor(stance);
  const roll = fakeRoll(options);
  const config = { data: { skill: { id: skill }, context: 'Skill' }, messageData: { speaker: {} } };
  const result = hooks.get('cosmere-rpg.preSkillRoll')!(roll, undefined, config);
  expect(result).toBeUndefined();
  return { roll, data: config.data };
}

function card(roll: Roll, extra = {}) {
  const html = document.createElement('div');
  html.innerHTML =
    '<div class="chat-card"><section class="chat-card-section skill"></section></div>';
  stances.onRenderCard({ rolls: [roll], ...extra } as never, html);
  return [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);
}

const d20 = (roll: Roll) => [roll.terms[0]!.number, roll.terms[0]!.modifiers];

describe('avantage sans fenêtre', () => {
  it.each([
    ['flamestance', 'inm'],
    ['ironstance', 'ins'],
    ['windstance', 'agi'],
  ])('%s : avantage sur le d20 d’un test de %s, dit sur la carte', (stance, skill) => {
    const { roll } = skillRoll(stance, skill, { advantageMode: 'none' });
    roll.evaluate();
    expect(d20(roll)).toEqual([2, ['kh']]);
    expect(roll.options.advantageMode).toBe('advantage');
    expect(roll.resetFormula).toHaveBeenCalled();
    expect(roll.evaluated).toHaveBeenCalledOnce();
    expect(card(roll)).toEqual([`Talent ${stance}: advantage on the d20.`]);
  });

  it('un désavantage sur le d20 : les deux s’annulent', () => {
    const { roll } = skillRoll('flamestance', 'inm', { advantageMode: 'disadvantage' });
    roll.evaluate();
    expect(d20(roll)).toEqual([1, []]);
    expect(card(roll)).toEqual(['Talent flamestance: its advantage cancels a disadvantage.']);
  });

  it('un désavantage sur le dé d’intrigue : les deux s’annulent, aucun dé doublé', () => {
    const { roll } = skillRoll('ironstance', 'ins', {
      plotDie: true,
      advantageModePlot: 'disadvantage',
    });
    roll.evaluate();
    expect(d20(roll)).toEqual([1, []]);
    expect(roll.terms[1]).toMatchObject({ number: 1, modifiers: [] });
    expect(roll.options.advantageModePlot).toBe('none');
  });

  it('avantage déjà sur le d20 : pas posé ailleurs d’office, la carte invite à choisir', () => {
    const { roll } = skillRoll('windstance', 'agi', { advantageMode: 'advantage', plotDie: true });
    roll.evaluate();
    expect(d20(roll)).toEqual([2, ['kh']]);
    expect(roll.terms[1]).toMatchObject({ number: 1, modifiers: [] });
    expect(card(roll)).toEqual([
      format('cosmere-advanced-cards.rolls.advantage.card.elsewhere', {
        name: 'Talent windstance',
      }),
    ]);
  });

  it('jet d’une action : la posture de l’acteur de l’objet', () => {
    const roll = fakeRoll();
    const config = { data: { skill: { id: 'inm' }, context: 'Item' } };
    hooks.get('cosmere-rpg.preItemRoll')!(
      roll,
      { actor: actor('flamestance'), system: {} },
      config,
    );
    roll.evaluate();
    expect(d20(roll)).toEqual([2, ['kh']]);
  });

  it('compatible avec le désavantage de « Soigner » sur soi, posé à l’évaluation', () => {
    const { roll } = skillRoll('flamestance', 'med', { advantageMode: 'none' });
    roll.evaluate();
    expect(d20(roll)).toEqual([1, []]);
    expect(roll.options.cacSources).toBeUndefined();
  });
});

describe('avantage dans la fenêtre de jet', () => {
  const open = (options = {}, stance = 'flamestance', skill = 'inm') => {
    const { roll, data } = skillRoll(stance, skill);
    return { roll, window: dialog(data, options) };
  };

  it('prérempli sur le d20, avec le message qui dit pourquoi', () => {
    const { roll, window } = open();
    expect(window.app.data.skillTest.advantageMode).toBe('advantage');
    expect(window.d20.classList).toContain('advantage');
    expect(window.note()).toContain('Talent flamestance: advantage on the d20.');
    window.submit(roll);
    expect(card(roll)).toEqual(['Talent flamestance: advantage on the d20.']);
  });

  it('retiré par le joueur : rien n’est reposé, rien sur la carte', () => {
    const { roll, window } = open();
    window.left(window.d20);
    expect(window.note()).toContain('advantage removed');
    window.submit(roll);
    expect(d20(roll)).toEqual([1, []]);
    expect(roll.options.advantageMode).toBe('none');
    expect(card(roll)).toEqual([]);
  });

  it('déplacé sur le dé d’intrigue', () => {
    const { roll, window } = open({ plot: true });
    window.left(window.d20);
    window.left(window.plotDie!);
    window.submit(roll);
    expect(card(roll)).toEqual(['Talent flamestance: advantage on the plot die.']);
  });

  it('dé d’intrigue décoché ensuite : la carte ne dit rien', () => {
    const { roll, window } = open({ plot: true });
    window.left(window.d20);
    window.left(window.plotDie!);
    window.submit(roll, false);
    expect(card(roll)).toEqual([]);
  });

  it.each(['d20', 'plotDie'] as const)('un désavantage posé sur %s annule les deux', (which) => {
    const { roll, window } = open({ plot: true });
    window.right(window[which]!);
    expect(window.app.data.skillTest.advantageMode).toBe('none');
    expect(window.app.data.plotDie.advantageMode).toBe('none');
    expect(window.note()).toContain('cancels a disadvantage');
    window.submit(roll);
    expect(card(roll)).toEqual(['Talent flamestance: its advantage cancels a disadvantage.']);
    // Le MJ garde la main : un second désavantage reste.
    window.right(window.d20);
    expect(window.app.data.skillTest.advantageMode).toBe('disadvantage');
  });

  it('redessinée : les choix du joueur restent', () => {
    const { window } = open();
    window.left(window.d20);
    hooks.get('renderApplicationV2')!(window.app, window.element);
    expect(window.app.data.skillTest.advantageMode).toBe('none');
    expect(window.element.querySelectorAll('.cac-roll-note')).toHaveLength(1);
  });

  it('une autre fenêtre n’est pas touchée', () => {
    skillRoll('flamestance', 'inm');
    const window = dialog({});
    expect(window.app.data.skillTest.advantageMode).toBe('none');
    expect(window.note()).toBe('');
  });
});

describe('fenêtre d’attaque', () => {
  function attack(stance: string, skill: string, preset: Mode = 'none', opportunity?: number) {
    const source = { actor: actor(stance), system: { skillTest: { opportunity } } };
    const options = { skillTest: { skill, advantageMode: preset } as Record<string, unknown> };
    expect(hooks.get('cosmere-rpg.preAttackRollConfiguration')!(options, source)).toBeUndefined();
    const window = dialog({}, { damage: 2, test: options.skillTest });
    const run = () => {
      // Le système reprend la fenêtre dans `options.skillTest`, puis jette le test sans fenêtre.
      const roll = fakeRoll({
        advantageMode: window.app.data.skillTest.advantageMode,
        cacSources: options.skillTest.cacSources,
        opportunity,
      });
      const config = {
        ...options.skillTest,
        data: { skill: { id: skill }, context: 'Attack' },
      };
      hooks.get('cosmere-rpg.preAttackRoll')!(roll, source, config);
      roll.evaluate();
      return roll;
    };
    return { options, window, run };
  }

  it('reprend l’avantage posé sur `options.skillTest`', () => {
    const { window, run } = attack('windstance', 'agi');
    expect(window.app.data.skillTest.advantageMode).toBe('advantage');
    expect(card(run())).toEqual(['Talent windstance: advantage on the d20.']);
  });

  it('déplacé sur un dé de dégâts', () => {
    const { window, run } = attack('windstance', 'agi');
    window.left(window.d20);
    window.left(window.damageDice[1]!);
    expect(card(run())).toEqual(['Talent windstance: advantage on a damage die.']);
  });

  it('avantage déjà posé : invite à choisir un autre dé, puis le suit', () => {
    const { window, run } = attack('windstance', 'agi', 'advantage');
    expect(window.note()).toContain('pick another die');
    window.left(window.damageDice[0]!);
    expect(card(run())).toEqual(['Talent windstance: advantage on a damage die.']);
  });

  it('désavantage déjà posé : annulé', () => {
    const { window, run } = attack('windstance', 'agi', 'disadvantage');
    expect(window.app.data.skillTest.advantageMode).toBe('none');
    const roll = run();
    expect(d20(roll)).toEqual([1, []]);
    expect(card(roll)).toEqual(['Talent windstance: its advantage cancels a disadvantage.']);
  });

  it('Blood : seuil de l’action abaissé, décochable', () => {
    const lowered = attack('bloodstance', 'hwp', 'none', 19);
    expect(lowered.window.note()).toContain('opportunity on 17 or more');
    expect(lowered.run().options.opportunity).toBe(17);

    const refused = attack('bloodstance', 'hwp');
    const box = refused.window.element.querySelector<HTMLInputElement>('.cac-opportunity')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    const roll = refused.run();
    expect(roll.options.opportunity).toBeUndefined();
    expect(card(roll)).toEqual([]);
  });
});

describe('plage d’opportunité de Blood', () => {
  it.each(['agi', 'ath', 'hwp', 'lwp', 'stl', 'thv'])('test physique (%s) : 18', (skill) => {
    const { roll } = skillRoll('bloodstance', skill);
    roll.evaluate();
    expect(roll.options.opportunity).toBe(18);
    expect(card(roll)).toEqual(['Talent bloodstance: opportunity on 18 or more on the d20.']);
  });

  it('survit à la fenêtre de jet', () => {
    const { roll, data } = skillRoll('bloodstance', 'ath');
    dialog(data).submit(roll);
    expect(roll.options.opportunity).toBe(18);
    expect(d20(roll)).toEqual([1, []]);
  });

  it('attaque de toute compétence, à partir du seuil de l’action', () => {
    const roll = fakeRoll({ opportunity: 19 });
    const config = { data: { skill: { id: 'ins' }, context: 'Attack' } };
    hooks.get('cosmere-rpg.preAttackRoll')!(
      roll,
      { actor: actor('bloodstance'), system: { skillTest: { opportunity: 19 } } },
      config,
    );
    roll.evaluate();
    expect(roll.options.opportunity).toBe(17);
  });

  it('pas un test d’une autre compétence', () => {
    const { roll } = skillRoll('bloodstance', 'inm');
    roll.evaluate();
    expect(roll.options.opportunity).toBeUndefined();
  });
});

describe('aucun effet', () => {
  it.each([
    ['sans posture', undefined, 'inm', () => {}],
    ['posture terminée', 'end-stance', 'inm', () => {}],
    ['autre compétence', 'flamestance', 'agi', () => {}],
    ['posture sans effet sur les jets', 'stonestance', 'inm', () => {}],
    ['jets désactivés', 'flamestance', 'inm', () => values.set('stancesRolls', false)],
    ['postures désactivées', 'flamestance', 'inm', () => values.set('stances', false)],
  ])('%s', (_, stance, skill, arrange) => {
    arrange();
    const { roll, data } = skillRoll(stance, skill);
    const window = dialog(data);
    window.submit(roll);
    expect(window.note()).toBe('');
    expect(roll.options).not.toHaveProperty('cacSources');
    expect(roll.options.opportunity).toBeUndefined();
    expect(d20(roll)).toEqual([1, []]);
  });

  it('réglage désactivé : une ancienne carte n’est plus enrichie ; une carte cachée ne l’est pas', () => {
    const { roll } = skillRoll('flamestance', 'inm');
    roll.evaluate();
    expect(card(roll, { isContentVisible: false })).toEqual([]);
    values.set('stancesRolls', false);
    expect(card(roll)).toEqual([]);
  });

  it('une erreur n’abandonne pas le jet', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = hooks.get('cosmere-rpg.preItemRoll')!(fakeRoll(), null, null);
    expect(result).toBeUndefined();
    vi.restoreAllMocks();
  });
});

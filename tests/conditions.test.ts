// @vitest-environment jsdom
// Restrained, Empowered, Disoriented et Prone (#67) : ce que chaque état apporte, puis les hooks du système avec une
// posture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as conditions from '../src/features/conditions';
import { conditionSources } from '../src/features/conditions/rolls';
import * as stances from '../src/features/stances';
import { registerRollSources, type RollContext, type RollItem } from '../src/roll-sources';
import { fakeRoll, openDialog } from './roll-doubles';

let hooks: Map<string, (...args: unknown[]) => unknown>;
let settings: Map<string, unknown>;
let targets: Set<unknown>;

const actor = (...statuses: string[]) => ({
  getMode: () => null as string | null,
  items: [{ name: 'Flame', system: { id: 'flamestance', modality: 'stance' } }],
  statuses: new Set(statuses),
  appliedEffects: [],
});

const token = (prone: boolean, hidden = false) => ({
  actor: actor(...(prone ? ['prone'] : [])),
  document: { hidden },
});

const weapon = (type: string): RollItem => ({
  system: { id: 'strike' },
  parent: { system: { attack: { type } } },
});
const MELEE = weapon('melee');

beforeEach(() => {
  hooks = new Map();
  settings = new Map();
  targets = new Set();
  const lookup = (key: string) => (en as Record<string, string>)[key] ?? key;
  vi.stubGlobal('game', {
    i18n: {
      localize: lookup,
      format: (key: string, data: Record<string, string> = {}) =>
        lookup(key).replace(/\{(\w+)\}/g, (_, name: string) => data[name]!),
    },
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        settings.set(key, data.default),
      get: (_: string, key: string) => settings.get(key),
    },
    user: { targets },
  });
  vi.stubGlobal('CONFIG', {
    COSMERE: {
      statuses: Object.fromEntries(
        ['restrained', 'empowered', 'disoriented', 'prone'].map((id) => [
          id,
          { label: id[0]!.toUpperCase() + id.slice(1) },
        ]),
      ),
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
    once: () => {},
  });
});

afterEach(() => vi.unstubAllGlobals());

const sources = (context: Partial<RollContext>, ...statuses: string[]) =>
  conditionSources({
    actor: actor(...statuses),
    skill: 'inm',
    isAttack: false,
    opportunity: null,
    ...context,
  });
const key = (name: string) => `cosmere-advanced-cards.rolls.conditions.${name}`;

describe('états de l’acteur', () => {
  it('sans état : rien', () => {
    expect(sources({})).toEqual([]);
  });

  it('Restrained : désavantage sur tout test, avec le rappel', () => {
    for (const skill of ['inm', 'prc', null]) {
      expect(sources({ skill }, 'restrained')).toEqual([
        { name: 'Restrained', mode: 'disadvantage', message: key('restrained') },
      ]);
    }
  });

  it('Empowered : avantage sur tout test', () => {
    expect(sources({}, 'empowered')).toEqual([{ name: 'Empowered', mode: 'advantage' }]);
  });

  it('Disoriented : désavantage en Perception, simple message ailleurs', () => {
    expect(sources({ skill: 'prc' }, 'disoriented')).toEqual([
      { name: 'Disoriented', mode: 'disadvantage' },
    ]);
    for (const skill of ['inm', null]) {
      expect(sources({ skill }, 'disoriented')).toEqual([
        { name: 'Disoriented', message: key('disoriented') },
      ]);
    }
  });
});

describe('Prone sur les cibles', () => {
  const attack = (item: RollItem = MELEE) => sources({ isAttack: true, item });
  const aim = (...tokens: unknown[]) => tokens.forEach((one) => targets.add(one));
  const advantage = [{ name: 'Prone', mode: 'advantage' }];

  it('sans cible, ou aucune à terre : rien', () => {
    expect(attack()).toEqual([]);
    aim(token(false));
    expect(attack()).toEqual([]);
  });

  it('toutes à terre, mêlée ou mains nues : avantage', () => {
    aim(token(true), token(true));
    expect(attack()).toEqual(advantage);
    for (const id of ['unarmed-attack', 'strike-unarmed']) {
      expect(attack({ system: { id } })).toEqual(advantage);
    }
  });

  it('une partie seulement : message', () => {
    aim(token(true), token(false));
    expect(attack()).toEqual([{ name: 'Prone', message: key('proneSome') }]);
  });

  const described = (value: string): RollItem => ({ system: { description: { value } } });

  it('action sans type, dont rien ne parle de portée : de mêlée', () => {
    aim(token(true));
    expect(attack({ system: {} })).toEqual(advantage);
    expect(attack(described('<p>Attack +3, reach 5 ft.</p>'))).toEqual(advantage);
  });

  it('action sans type qui parle de portée : message, pas d’avantage', () => {
    aim(token(true));
    for (const text of ['range 80/320 ft', 'Ranged attack', 'Portée 6 m', 'Attaque à distance']) {
      expect(attack(described(`<p>${text}</p>`))).toEqual([
        { name: 'Prone', message: key('proneUnknown') },
      ]);
    }
  });

  describe('selon la distance entre les jetons', () => {
    // Cases de 100 px pour 5 pieds ; l'attaquant en (0, 0).
    const placed = (column: number, extra: object = {}) => ({
      x: column * 100,
      y: 0,
      elevation: 0,
      width: 1,
      height: 1,
      parent: { grid: { size: 100, distance: 5 } },
      ...extra,
    });
    const at = (column: number) => ({ actor: actor('prone'), document: placed(column) });
    const from = (item: RollItem, ...documents: object[]) =>
      sources({
        isAttack: true,
        item,
        actor: { ...actor(), getActiveTokens: () => documents },
      });
    const self = placed(0);
    const far = [{ name: 'Prone', message: key('proneFar') }];
    const long = (active: boolean): RollItem => ({
      system: {},
      parent: {
        system: { attack: { type: 'melee', range: { value: 5 } } },
        isTraitActive: (trait: string) => active && trait === 'reach',
      },
    });

    it('arme de mêlée : avantage à portée, message au-delà (lancer)', () => {
      aim(at(1));
      expect(from(MELEE, self)).toEqual(advantage);
      targets.clear();
      aim(at(2));
      expect(from(MELEE, self)).toEqual(far);
    });

    it('allonge : une case de plus, si le trait est actif', () => {
      aim(at(2));
      expect(from(long(true), self)).toEqual(advantage);
      expect(from(long(false), self)).toEqual(far);
    });

    it('l’altitude compte', () => {
      aim({ actor: actor('prone'), document: placed(1, { elevation: 15 }) });
      expect(from(MELEE, self)).toEqual(far);
    });

    it('attaque sans arme : l’allonge écrite dans la description, sinon 5 pieds', () => {
      aim(at(2));
      expect(from(described('Attack +3, reach 10 ft.'), self)).toEqual(advantage);
      expect(from(described('Allonge 3 m'), self)).toEqual(advantage);
      expect(from(described('Attack +3.'), self)).toEqual(far);
      expect(from({ system: { id: 'unarmed-attack' } }, self)).toEqual(far);
    });

    it('attaque de jet (allonge et portée) : la distance décide', () => {
      const thrown = described('reach 5 ft or range 20/60 ft');
      aim(at(1));
      expect(from(thrown, self)).toEqual(advantage);
      targets.clear();
      aim(at(4));
      expect(from(thrown, self)).toEqual(far);
    });

    it('le jeton contrôlé compte parmi ceux de l’acteur', () => {
      aim(at(5));
      expect(from(MELEE, self, placed(4, { object: { controlled: true } }))).toEqual(advantage);
    });

    it('sans jeton de l’attaquant : comme sans distance', () => {
      aim(at(9));
      expect(from(MELEE)).toEqual(advantage);
      expect(from(described('reach 5 ft or range 20/60 ft'))).toEqual([
        { name: 'Prone', message: key('proneUnknown') },
      ]);
    });
  });

  it('arme à distance : message, pas d’avantage', () => {
    aim(token(true));
    expect(attack(weapon('ranged'))).toEqual([{ name: 'Prone', message: key('proneRanged') }]);
  });

  it('hors attaque, ou un soin : rien', () => {
    aim(token(true));
    expect(sources({ item: MELEE })).toEqual([]);
    expect(attack({ system: { damage: { type: 'heal' } } })).toEqual([]);
  });

  it('un jeton caché ne révèle pas son état', () => {
    aim(token(true, true));
    expect(attack()).toEqual([]);
    aim(token(true));
    expect(attack()).toEqual([{ name: 'Prone', message: key('proneSome') }]);
  });
});

describe('par les hooks du système', () => {
  beforeEach(() => {
    stances.register();
    conditions.register();
    registerRollSources();
  });

  function card(roll: { options: object }) {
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

  it('Flamestance et Restrained s’annulent', () => {
    const roller = { ...actor('restrained'), getMode: () => 'flamestance' };
    const roll = skillRoll(roller);
    expect(roll.options.advantageMode).toBe('none');
    expect(card(roll)).toEqual([
      'Flame: its advantage cancels a disadvantage.',
      'Restrained: its disadvantage cancels an advantage.',
      'Restrained: the disadvantage does not apply to a test to escape; remove it in that case.',
    ]);
  });

  it('réglage coupé : aucun état n’agit', () => {
    settings.set('conditions', false);
    const roll = skillRoll(actor('restrained', 'empowered', 'disoriented'));
    expect(roll.options.advantageMode).toBe('none');
    expect(card(roll)).toEqual([]);
  });

  it('attaque avec fenêtre : la frappe d’une arme contre une cible à terre', () => {
    targets.add(token(true));
    const options = { skillTest: { skill: 'lwp' } as { cacSources?: unknown } };
    const item = { ...MELEE, actor: actor() };
    hooks.get('cosmere-rpg.preAttackRollConfiguration')!(options, item);
    const dialog = openDialog(hooks, {}, { test: options.skillTest });
    expect(dialog.app.data.skillTest.advantageMode).toBe('advantage');
    expect(dialog.note()).toContain('Prone');
  });

  it('attaque sans fenêtre : l’action jetée donne le type', () => {
    targets.add(token(true));
    const roll = fakeRoll({ advantageMode: 'none' });
    const item = { ...MELEE, actor: actor() };
    hooks.get('cosmere-rpg.preAttackRoll')!(roll, item, {
      data: { skill: { id: 'lwp' }, context: 'Attack' },
    });
    roll.evaluate();
    expect(roll.options.advantageMode).toBe('advantage');
    expect(card(roll)).toEqual(['Prone: advantage on the d20.']);
  });
});
